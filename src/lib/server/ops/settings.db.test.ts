/**
 * Database tests for the board settings' one save path (ops/settings.ts), shared by the admin's Save bar and the
 * agents' update_settings: a patch changes only its fields, writes a history line naming them and refreshes the
 * board's caches; a patch that changes nothing writes nothing; the admin's rules hold for both (limits, at least one
 * section, the badge on Free); a field outside what agents may change is refused by name, not dropped; saves of the
 * same board take turns; and what get_settings returns goes back as a no-op.
 * They run only when TEST_DATABASE_URL points at a throwaway Postgres with the migrations applied (`npm run test:db`
 * makes one), and are skipped otherwise.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const url = process.env.TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url;
process.env.AUTH_SECRET ??= "settings-db-test-secret-0123456789abcdef";
delete process.env.DUCTMAP_MODE;
delete process.env.SMTP_URL;
delete process.env.GEMINI_API_KEY;

// Which cache tags a save refreshed: updateTag from the admin, revalidateTag from an agent.
const tags = vi.hoisted(() => ({ updated: [] as string[], revalidated: [] as string[] }));
vi.mock("next/cache", () => ({
  updateTag: (t: string) => void tags.updated.push(t),
  revalidateTag: (t: string) => void tags.revalidated.push(t),
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => {} }), headers: async () => new Headers() }));

describe.runIf(!!url)("board settings: the shared save path (database)", () => {
  let db: typeof import("@/db")["db"];
  let schema: typeof import("@/db")["schema"];
  let ops: typeof import("./settings");
  let AS: typeof import("../admin-settings");
  let K: typeof import("../agents");
  let I: typeof import("../instance");

  const unique = () => `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

  /** A board with the default statuses and its owner, Maya; `actor` is her, `agent` a key named Claude. */
  async function board(plan: "self" | "free" | "paid" = "self", settings: Record<string, unknown> = {}) {
    const { DEFAULT_STATUSES } = await import("@/db/defaults");
    const [b] = await db.insert(schema.boards).values({ slug: unique(), name: "Harbor", plan, settings: settings as never }).returning();
    await db.insert(schema.statuses).values(DEFAULT_STATUSES.map((s, position) => ({ boardId: b.id, position, ...s })));
    const [maya] = await db.insert(schema.users).values({ name: "Maya", email: `${unique()}@example.com`, emailVerified: true }).returning();
    await db.insert(schema.members).values({ boardId: b.id, userId: maya.id, role: "owner" });
    const fresh = async () => (await db.query.boards.findFirst({ where: (x, { eq }) => eq(x.id, b.id) }))!;
    const { row: key } = await K.createKey({ board: b, user: { id: maya.id, name: maya.name, email: maya.email } }, { name: "Claude", scope: "write" });
    return {
      board: b,
      fresh,
      actor: async () => ({ board: await fresh(), user: { id: maya.id, name: maya.name, email: maya.email } }),
      agent: async () => ({ board: await fresh(), user: { id: null, name: "Claude", email: null }, key: { id: key.id, name: key.name } }),
    };
  }

  const history = (boardId: string) =>
    db.query.activity.findMany({ where: (a, { and, eq }) => and(eq(a.boardId, boardId), eq(a.kind, "settings.saved")) });

  beforeAll(async () => {
    ({ db, schema } = await import("@/db"));
    ops = await import("./settings");
    AS = await import("../admin-settings");
    K = await import("../agents");
    I = await import("../instance");
  });

  beforeEach(() => {
    tags.updated.length = 0;
    tags.revalidated.length = 0;
  });

  it("changes only the patched fields, writes one history line naming them, and refreshes the board's caches", async () => {
    const h = await board();
    const before = await ops.readSettings(h.board);
    const r = await ops.updateSettings(await h.actor(), { requests: { whoCanPost: "approve" }, display: { showVotes: false }, statuses: [{ id: "done", label: "Released" }] });
    expect(r).toMatchObject({ ok: true, changed: ["display.showVotes", "requests.whoCanPost", "statuses.done.label"] });

    const after = await ops.readSettings(await h.fresh());
    expect(after.requests.whoCanPost).toBe("approve");
    expect(after.display.showVotes).toBe(false);
    expect(after.statuses.find((s) => s.kind === "done")?.label).toBe("Released");
    // Everything else is as it was.
    expect({ ...after, requests: before.requests, display: before.display, statuses: before.statuses }).toEqual(before);
    expect(r.ok && r.settings).toEqual(after);

    const lines = await history(h.board.id);
    expect(lines).toHaveLength(1);
    expect(lines[0].data).toEqual({ changed: ["display.showVotes", "requests.whoCanPost", "statuses.done.label"] });
    expect(lines[0].actorId).not.toBeNull();
    // A teammate's save: updateTag, for the board's pages and the host lookups.
    expect(tags.updated).toEqual(expect.arrayContaining([`board:${h.board.id}`, "boards"]));
  });

  it("writes nothing for a patch that matches what's saved", async () => {
    const h = await board();
    await ops.updateSettings(await h.actor(), { website: "harbor.app", requests: { whoCanPost: "approve" } });
    tags.updated.length = 0;
    const lines = (await history(h.board.id)).length;

    // The same values, a saved website given with its scheme, and a status by its saved label.
    const r = await ops.updateSettings(await h.actor(), { requests: { whoCanPost: "approve" }, website: "https://harbor.app", statuses: [{ id: "planned", label: "Planned" }] });
    expect(r).toMatchObject({ ok: true, changed: [] });
    expect(r.ok && r.settings.website).toBe("https://harbor.app");
    expect(await history(h.board.id)).toHaveLength(lines);
    expect(tags.updated).toEqual([]);
  });

  it("holds an agent's patch to the admin's rules, with a sentence for each", async () => {
    const h = await board();
    const run = async (patch: unknown) => ops.updateSettings(await h.agent(), patch);
    await expect(run({ name: "" })).rejects.toThrow(/Add your product’s name/);
    await expect(run({ name: "x".repeat(61) })).rejects.toThrow(/under 60 characters/);
    await expect(run({ sections: { roadmap: false, requests: false, changelog: false } })).rejects.toThrow(/at least one part/);
    await expect(run({ brandColor: "blue" })).rejects.toMatchObject({ issues: [{ message: "Pick a colour.", path: ["brandColor"] }] });
    await expect(run({ website: "not a site" })).rejects.toThrow(/doesn’t look right/);
    await expect(run({ requests: { whoCanPost: "anyone" } })).rejects.toThrow();
    await expect(run({ statuses: [{ id: "shipping", label: "Out" }] })).rejects.toThrow(/no status “shipping”.*backlog, planned, progress, done/);
    await expect(run({ requests: { declineTemplates: Array.from({ length: 21 }, (_, i) => ({ name: `R${i}`, body: "No." })) } })).rejects.toThrow();
    expect(await history(h.board.id)).toHaveLength(0);
    expect((await h.fresh()).name).toBe("Harbor");
  });

  it("refuses fields agents can't change by name, never dropping them", async () => {
    const h = await board();
    const run = async (patch: unknown) => ops.updateSettings(await h.agent(), patch);
    await expect(run({ slug: "taken" })).rejects.toThrow(/can’t change “slug”.*address/);
    await expect(run({ customDomain: "roadmap.example.com" })).rejects.toThrow(/can’t change “customDomain”.*Domain/);
    await expect(run({ plan: "paid" })).rejects.toThrow(/can’t change “plan”.*billing/);
    await expect(run({ logoUrl: "/uploads/x.png" })).rejects.toThrow(/can’t change “logoUrl”/);
    await expect(run({ ai: { on: false } })).rejects.toThrow(/can’t change “ai”/);
    await expect(run({ name: "Harbour", favourite: 1 })).rejects.toThrow(/can’t change “favourite”.*It changes only: name/);
    // A field inside a part is refused too, with where it was.
    await expect(run({ requests: { whoCanPost: "approve", allowAnonymous: true } })).rejects.toThrow(/can’t change “requests\.allowAnonymous”/);
    await expect(run({ statuses: [{ id: "done", position: 0 }] })).rejects.toThrow(/can’t change “statuses\.0\.position”/);
    const b = await h.fresh();
    expect(b.name).toBe("Harbor");
    expect(b.plan).toBe("self");
  });

  it("keeps the badge on Free, while Pro can hide it and a downgraded board still saves", async () => {
    const free = await board("free");
    await expect(ops.updateSettings(await free.agent(), { badge: false })).rejects.toThrow(/badge.*Pro/);
    // The admin's own save goes the same way.
    const saved = await AS.savedWork(free.board);
    await expect(ops.saveSettings(await free.actor(), { general: { ...saved.general, badge: false } })).rejects.toThrow(/badge.*Pro/);
    expect((await free.fresh()).settings).not.toHaveProperty("badge", false);

    const pro = await board("paid", { badge: true });
    expect(await ops.updateSettings(await pro.agent(), { badge: false })).toMatchObject({ ok: true, changed: ["badge"] });

    // Hidden on Pro, then back on Free: the board can still save other things.
    const downgraded = await board("free", { badge: false });
    expect(await ops.updateSettings(await downgraded.agent(), { name: "Harbour" })).toMatchObject({ ok: true, changed: ["name"] });
  });

  it("an agent's save expires the caches at once and is in the history under the key", async () => {
    const h = await board();
    const r = await ops.updateSettings(await h.agent(), { tagline: "Docks for your boats", changelog: { digest: "instant" }, emailFooter: "links" });
    expect(r).toMatchObject({ ok: true, changed: ["tagline", "changelog.digest", "emailFooter"] });
    expect(tags.revalidated).toEqual(expect.arrayContaining([`board:${h.board.id}`, "boards"]));
    expect(tags.updated).toEqual([]);
    const b = await h.fresh();
    expect(b.tagline).toBe("Docks for your boats");
    expect(b.settings).toMatchObject({ emailFooter: "links", changelog: { digest: "instant" } });
    const [line] = await history(h.board.id);
    expect(line.actorId).toBeNull();
    expect(line.apiKeyId).not.toBeNull();
    expect(line.data).toMatchObject({ agent: "Claude" });
  });

  it("names the admin-only parts in the admin's history line too", async () => {
    const h = await board();
    const saved = await AS.savedWork(h.board);
    const r = await ops.saveSettings(await h.actor(), { areas: { show: true, list: [{ id: "new:1", name: "Mobile" }] }, general: { ...saved.general, name: "Harbour" } });
    expect(r).toMatchObject({ ok: true, changed: ["name", "areas"] });
    expect(r.ok && r.saved.areas.list.map((a) => a.name)).toEqual(["Mobile"]);
    expect((await history(h.board.id))[0].data).toEqual({ changed: ["name", "areas"] });
  });
  it("returns the email server as just saved, so the next save keeps its password", async () => {
    const h = await board();
    const was = (await I.emailConfig()).smtp;
    try {
      const saved = await AS.savedWork(h.board);
      const smtp = { host: "smtp.example.com", port: "587", security: "starttls" as const, user: "mailer", password: "s3cret", from: "team@example.com" };
      const r = await ops.saveSettings(await h.actor(), { smtp });
      expect(r).toMatchObject({ ok: true, changed: ["email server"], saved: { smtp: { ...smtp, password: "" } } });
      // The form's next save (the password left empty) keeps the stored one.
      expect(saved.smtp?.host).not.toBe("smtp.example.com");
      await ops.saveSettings(await h.actor(), { smtp: { ...smtp, from: "news@example.com", password: "" } });
      expect((await I.emailConfig()).smtp).toMatchObject({ host: "smtp.example.com", from: "news@example.com", password: "s3cret" });
      expect((await history(h.board.id)).map((l) => l.data)).toEqual([{ changed: ["email server"] }, { changed: ["email server"] }]);
    } finally {
      await I.saveEmail(was);
    }
  });

  it("writes the activity line for an AI key once the key is saved", async () => {
    const h = await board();
    try {
      const r = await ops.saveSettings(await h.actor(), { ai: { on: true, dup: true, draft: false, summary: true, key: `AIza${"x".repeat(30)}`, removeKey: false } });
      expect(r).toMatchObject({ ok: true, changed: ["ai", "ai key"] });
      expect((await I.extras()).gemini?.key).toBe(`AIza${"x".repeat(30)}`);
      expect((await history(h.board.id)).map((l) => l.data)).toEqual([{ changed: ["ai", "ai key"] }]);
      // With the key gone, Gemini can't be the duplicate finder.
      await ops.saveSettings(await h.actor(), { ai: { on: true, dup: true, draft: false, summary: true, key: "", removeKey: true } });
      expect((await I.extras()).gemini).toBeNull();
      await expect(ops.updateSettings(await h.agent(), { requests: { duplicateMethod: "gemini" } })).rejects.toThrow(/Gemini needs an API key/);
    } finally {
      await I.saveExtras({ geminiKey: null });
    }
  });

  it("lets two saves at once both land", async () => {
    const h = await board();
    // Both start from the same board row, read before either saves.
    const [a, b] = [await h.agent(), await h.agent()];
    const [ra, rb] = await Promise.all([ops.updateSettings(a, { requests: { whoCanPost: "approve" } }), ops.updateSettings(b, { display: { showVotes: false } })]);
    expect(ra).toMatchObject({ ok: true, changed: ["requests.whoCanPost"] });
    expect(rb).toMatchObject({ ok: true, changed: ["display.showVotes"] });
    const now = await ops.readSettings(await h.fresh());
    expect(now.requests.whoCanPost).toBe("approve");
    expect(now.display.showVotes).toBe(false);
  });

  it("shows or hides areas without touching them", async () => {
    const h = await board();
    await db.insert(schema.areas).values([
      { boardId: h.board.id, name: "Mobile", position: 0 },
      { boardId: h.board.id, name: "Web", position: 1 },
    ]);
    const agent = await h.agent();
    // An area made after the agent's board row was read stays too.
    await db.insert(schema.areas).values({ boardId: h.board.id, name: "API", position: 2 });
    const r = await ops.updateSettings(agent, { display: { showAreas: false } });
    expect(r).toMatchObject({ ok: true, changed: ["display.showAreas"] });
    const areas = await db.query.areas.findMany({ where: (a, { eq }) => eq(a.boardId, h.board.id) });
    expect(areas.map((a) => a.name).sort()).toEqual(["API", "Mobile", "Web"]);
  });

  it("takes back what get_settings returns as a no-op, ids, kinds and badgeShows included", async () => {
    const h = await board("free");
    const view = await ops.readSettings(h.board);
    expect(view).toMatchObject({ badge: true, badgeShows: true });
    expect(await ops.updateSettings(await h.agent(), view)).toMatchObject({ ok: true, changed: [] });
    const done = view.statuses.find((s) => s.kind === "done")!;
    await expect(ops.updateSettings(await h.agent(), { statuses: [{ id: done.id, kind: "backlog" }] })).rejects.toThrow(/kind never changes.*done/);
    await expect(ops.updateSettings(await h.agent(), { badgeShows: false })).rejects.toThrow(/always shows on Free/);
    expect(await history(h.board.id)).toEqual([]);

    const pro = await board("paid", { badge: true });
    const r = await ops.updateSettings(await pro.agent(), { badge: false, badgeShows: false });
    expect(r).toMatchObject({ ok: true, changed: ["badge"], settings: { badge: false, badgeShows: false } });
  });

  it("saves nothing for spaces around text, and keeps an http:// website unless the patch sets one", async () => {
    const h = await board();
    await db.update(schema.boards).set({ websiteUrl: "http://harbor.app" }).where((await import("drizzle-orm")).eq(schema.boards.id, h.board.id));
    const r = await ops.updateSettings(await h.agent(), {
      statuses: [{ id: "done", label: " Shipped ", description: "Shipped. Go try it! " }],
      tagline: "  ",
      website: "http://harbor.app/",
      requests: { declineTemplates: (await ops.readSettings(await h.fresh())).requests.declineTemplates.map((t) => ({ name: ` ${t.name}`, body: `${t.body} ` })) },
    });
    expect(r).toMatchObject({ ok: true, changed: [], settings: { website: "http://harbor.app" } });
    expect(tags.revalidated).toEqual([]);

    // Any other general change leaves the website as it was saved; the admin's Save too.
    expect(await ops.updateSettings(await h.agent(), { name: "Harbour" })).toMatchObject({ ok: true, changed: ["name"] });
    const saved = await AS.savedWork(await h.fresh());
    await ops.saveSettings(await h.actor(), { general: { ...saved.general, tagline: "Docks" } });
    expect((await h.fresh()).websiteUrl).toBe("http://harbor.app");
    // Set, it's normalized: a scheme, no trailing slash.
    expect(await ops.updateSettings(await h.agent(), { website: "harbor.dev/" })).toMatchObject({ ok: true, changed: ["website"], settings: { website: "https://harbor.dev" } });
  });

  it("refuses prototype keys and a status from another board by name", async () => {
    const h = await board();
    const other = await board();
    const run = async (patch: unknown) => ops.updateSettings(await h.agent(), patch);
    await expect(run({ toString: "x" })).rejects.toThrow(/^update_settings can’t change “toString”\. It changes only: name/);
    await expect(run({ constructor: "x" })).rejects.toThrow(/^update_settings can’t change “constructor”\. It changes only: name/);
    await expect(run(JSON.parse('{"__proto__": {"name": "x"}}'))).rejects.toThrow(/can’t change “__proto__”/);
    await expect(run(JSON.parse('{"requests": {"__proto__": {"whoCanPost": "approve"}}}'))).rejects.toThrow(/can’t change “requests\.__proto__”/);
    await expect(run({ requests: { constructor: 1 } })).rejects.toThrow(/can’t change “requests\.constructor”/);
    const theirs = (await ops.readSettings(other.board)).statuses[0];
    await expect(run({ statuses: [{ id: theirs.id, label: "Taken" }] })).rejects.toThrow(/no status/);
    expect((await ops.readSettings(other.board)).statuses[0].label).toBe(theirs.label);
    expect(await history(h.board.id)).toEqual([]);
  });
});
