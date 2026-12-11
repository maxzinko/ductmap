/**
 * Database tests for cloud sign-up: finishing a draft is where races matter. They run only when TEST_DATABASE_URL
 * points at a throwaway Postgres with the migrations applied (`npm run test:db` makes one), and are skipped otherwise.
 */
import { beforeAll, describe, expect, it } from "vitest";
import type { Draft } from "@/lib/signup";

const url = process.env.TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url;

describe.runIf(!!url)("sign-up drafts (database)", () => {
  // Imported after DATABASE_URL is set, so the pool connects to the test database.
  let db: typeof import("@/db")["db"];
  let schema: typeof import("@/db")["schema"];
  let S: typeof import("./signup");
  let L: typeof import("@/lib/signup");

  beforeAll(async () => {
    ({ db, schema } = await import("@/db"));
    S = await import("./signup");
    L = await import("@/lib/signup");
  });

  const unique = () => `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

  function draft(slug: string): Draft {
    return {
      ...L.emptyDraft(),
      step: "account",
      site: { url: "https://harbor.app/", name: "Harbor", tagline: "Invoicing", color: "#0d9488", logoUrl: null },
      slug,
      hideBacklog: true,
      statuses: { backlog: "Ideas", planned: "Up next", progress: "Building", done: "Live" },
      items: [
        { title: "Dark mode", type: "feature", kind: "progress", sample: false },
        { title: "Export to CSV", type: "feature", kind: "planned", sample: true },
      ],
    };
  }

  async function user() {
    const [u] = await db.insert(schema.users).values({ name: "Maya", email: `${unique()}@example.com`, emailVerified: true }).returning();
    return { id: u.id, email: u.email, name: u.name, image: null };
  }

  const boardsWith = (slug: string) => db.query.boards.findMany({ where: (b, { eq }) => eq(b.slug, slug) });

  it("makes the board, its stages, items and owner in one go, and marks the draft used", async () => {
    const slug = unique();
    const id = await S.createDraft(draft(slug));
    const u = await user();
    const r = await S.finishDraft(u, id);
    expect(r.created).toBe(true);

    const board = await db.query.boards.findFirst({ where: (b, { eq }) => eq(b.id, r.boardId) });
    expect(board).toMatchObject({ slug, name: "Harbor", brandColor: "#0d9488", plan: "free", websiteUrl: "https://harbor.app/" });
    const statuses = await db.query.statuses.findMany({ where: (x, { eq }) => eq(x.boardId, r.boardId), orderBy: (x, { asc }) => asc(x.position) });
    expect(statuses.map((x) => [x.kind, x.label, x.hidden])).toEqual([
      ["backlog", "Ideas", true],
      ["planned", "Up next", false],
      ["progress", "Building", false],
      ["done", "Live", false],
    ]);
    expect(statuses[1].color).toBe("cyan"); // Planned follows the teal brand
    const items = await db.query.items.findMany({ where: (x, { eq }) => eq(x.boardId, r.boardId) });
    expect(items.map((i) => i.title).sort()).toEqual(["Dark mode", "Export to CSV"]);
    const members = await db.query.members.findMany({ where: (m, { eq }) => eq(m.boardId, r.boardId) });
    expect(members).toEqual([expect.objectContaining({ userId: u.id, role: "owner" })]);
    const row = await S.draftRow(id);
    expect(row?.usedAt).toBeInstanceOf(Date);
    expect(row?.boardId).toBe(r.boardId);
    expect(await S.openDraft(id)).toBeNull();
  });

  it("makes one board when the same draft is finished twice at once", async () => {
    const slug = unique();
    const id = await S.createDraft(draft(slug));
    const u = await user();
    const results = await Promise.allSettled(Array.from({ length: 5 }, () => S.finishDraft(u, id)));
    const ok = results.filter((r) => r.status === "fulfilled").map((r) => (r as PromiseFulfilledResult<{ boardId: string; created: boolean }>).value);
    expect(ok).toHaveLength(5);
    expect(new Set(ok.map((r) => r.boardId)).size).toBe(1);
    expect(ok.filter((r) => r.created)).toHaveLength(1);
    expect(await boardsWith(slug)).toHaveLength(1);
    // And opening the link again later finds the same board.
    expect((await S.finishDraft(u, id)).boardId).toBe(ok[0].boardId);
  });

  it("makes one board when two drafts race for the same link, and tells the other it was just taken", async () => {
    const slug = unique();
    const [a, b] = await Promise.all([S.createDraft(draft(slug)), S.createDraft(draft(slug))]);
    const [ua, ub] = await Promise.all([user(), user()]);
    const results = await Promise.allSettled([S.finishDraft(ua, a), S.finishDraft(ub, b)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const lost = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(lost.reason).toBeInstanceOf(S.SignupError);
    expect(lost.reason.code).toBe("taken");
    expect(lost.reason.message).toMatch(/took that link/);
    expect(await boardsWith(slug)).toHaveLength(1);
    // The loser's draft is still open, so they can pick another link and finish.
    const loser = results[0].status === "rejected" ? a : b;
    expect(await S.openDraft(loser)).not.toBeNull();
  });

  it("won't hand a used draft to someone else", async () => {
    const id = await S.createDraft(draft(unique()));
    await S.finishDraft(await user(), id);
    await expect(S.finishDraft(await user(), id)).rejects.toMatchObject({ code: "used" });
  });

  it("keeps reserved links for their owner", async () => {
    process.env.RESERVED_SLUG_OWNERS = "boss@ductmap.test:roadmap";
    try {
      expect((await S.slugStatus("roadmap", null)).state).toBe("reserved");
      expect((await S.slugStatus("roadmap", "boss@ductmap.test")).state).toBe("ok");
      const id = await S.createDraft(draft("roadmap"));
      await expect(S.finishDraft(await user(), id)).rejects.toMatchObject({ code: "reserved" });
      const [boss] = await db.insert(schema.users).values({ name: "Boss", email: "boss@ductmap.test", emailVerified: true }).returning();
      const r = await S.finishDraft({ id: boss.id, email: boss.email }, id);
      expect(r.slug).toBe("roadmap");
    } finally {
      delete process.env.RESERVED_SLUG_OWNERS;
    }
  });

  it("says a link is taken, with free alternatives", async () => {
    const slug = unique();
    await S.finishDraft(await user(), await S.createDraft(draft(slug)));
    const r = await S.slugStatus(slug, null);
    expect(r.state).toBe("taken");
    expect(r.alternatives.length).toBeGreaterThan(0);
    expect(r.alternatives).not.toContain(slug);
    expect((await S.slugStatus(unique(), null)).state).toBe("ok");
    expect((await S.slugStatus("No Good", null)).state).toBe("invalid");
  });

  it("refuses to save a draft that doesn't fit, and forgets drafts after a day", async () => {
    const id = await S.createDraft(draft(unique()));
    await expect(S.saveDraft(id, { ...draft("Bad Slug") })).rejects.toThrow();
    const later = new Date(Date.now() + 25 * 3600_000);
    // Only this test's draft: other test files share the database and have drafts of their own in flight.
    expect(await S.pruneDrafts(later, [id])).toBe(1);
    expect(await S.draftRow(id)).toBeNull();
  });
});
