/**
 * Database tests for a request's life at both ends: the team's email when a new one reaches them (in both posting
 * modes, with the setting off, and never to a teammate who posted it), and deleting one (its votes, history and
 * queued email go, the board's pages refresh, a roadmap item it was accepted onto stays, requests merged into it go
 * or move on, and nothing about it is queued or logged after it's gone).
 * They run only when TEST_DATABASE_URL points at a throwaway Postgres with the migrations applied (`npm run test:db`
 * makes one), and are skipped otherwise.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { BoardSettings } from "@/db/schema";

const url = process.env.TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url;
process.env.AUTH_SECRET ??= "requests-db-test-secret-0123456789abcdef";
process.env.APP_URL = "https://app.example.test";
delete process.env.DUCTMAP_MODE;

// Which cache tags a change refreshed: updateTag from the admin, revalidateTag from an agent.
const tags = vi.hoisted(() => ({ updated: [] as string[], revalidated: [] as string[] }));
vi.mock("next/cache", () => ({
  updateTag: (t: string) => void tags.updated.push(t),
  revalidateTag: (t: string) => void tags.revalidated.push(t),
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => {} }), headers: async () => new Headers() }));
// Who is signed in, for the admin's Undo (the only server action used here).
const session = vi.hoisted(() => ({ user: null as { id: string; email: string; name: string; image: null } | null }));
vi.mock("../session", async (real) => ({ ...(await real<typeof import("../session")>()), currentUser: async () => session.user }));
// Makes the team's email fail, to check a post goes through without it.
const failTeamMail = vi.hoisted(() => ({ on: false }));
vi.mock("../notify", async (real) => {
  const notify = await real<typeof import("../notify")>();
  return {
    ...notify,
    notifyTeamOfRequest: async (...args: Parameters<typeof notify.notifyTeamOfRequest>) => {
      if (failTeamMail.on) throw new Error("The outbox is down");
      return notify.notifyTeamOfRequest(...args);
    },
  };
});

describe.runIf(!!url)("requests: the team's email and delete (database)", () => {
  let db: typeof import("@/db")["db"];
  let schema: typeof import("@/db")["schema"];
  let D: typeof import("drizzle-orm");
  let V: typeof import("../visitors");
  let ops: typeof import("./requests");
  let N: typeof import("../notify");
  let O: typeof import("../outbox");
  let A: typeof import("../admin");
  let undoDecision: typeof import("@/app/admin/requests/actions")["undoDecision"];
  let boardSettingsDefaults: BoardSettings;

  const unique = () => `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

  async function user(name: string) {
    const [u] = await db.insert(schema.users).values({ name, email: `${name.toLowerCase()}-${unique()}@example.com`, emailVerified: true }).returning();
    return u;
  }

  /** A board with the default statuses and a team of two: Maya (owner) and Sam (editor). */
  async function board(requests: Partial<BoardSettings["requests"]> = {}) {
    const { DEFAULT_STATUSES } = await import("@/db/defaults");
    const [b] = await db
      .insert(schema.boards)
      .values({ slug: unique(), name: "Harbor", settings: { ...boardSettingsDefaults, requests: { ...boardSettingsDefaults.requests, ...requests } } })
      .returning();
    const statuses = await db.insert(schema.statuses).values(DEFAULT_STATUSES.map((s, position) => ({ boardId: b.id, position, ...s }))).returning();
    const maya = await user("Maya");
    const sam = await user("Sam");
    await db.insert(schema.members).values([
      { boardId: b.id, userId: maya.id, role: "owner" },
      { boardId: b.id, userId: sam.id, role: "editor" },
    ]);
    const actor = { board: b, user: { id: maya.id, name: maya.name, email: maya.email } };
    return { board: b, maya, sam, actor, planned: statuses.find((s) => s.kind === "planned")! };
  }

  async function visitor(boardId: string, email = `${unique()}@example.com`, name: string | null = "Ana") {
    const [v] = await db.insert(schema.visitors).values({ boardId, email, name, verifiedAt: new Date() }).returning();
    return v;
  }

  const teamMail = (boardId: string) =>
    db.query.outbox.findMany({ where: (o, { and, eq }) => and(eq(o.boardId, boardId), eq(o.kind, "new_request")) });
  const post = (b: { id: string }, visitorId: string, title = "Export to CSV") =>
    V.postRequest(b as Parameters<typeof V.postRequest>[0], visitorId, { type: "feature", title, details: "We close the books every month." });

  beforeAll(async () => {
    ({ db, schema } = await import("@/db"));
    ({ boardSettingsDefaults } = await import("@/db/schema"));
    D = await import("drizzle-orm");
    V = await import("../visitors");
    ops = await import("./requests");
    N = await import("../notify");
    O = await import("../outbox");
    A = await import("../admin");
    ({ undoDecision } = await import("@/app/admin/requests/actions"));
  });

  beforeEach(() => {
    tags.updated.length = 0;
    tags.revalidated.length = 0;
  });

  /* ---------- the team's email ---------- */

  it("verified posting: emails every teammate once the visitor confirms, when the request goes public", async () => {
    const h = await board({ whoCanPost: "verified" });
    const { code } = await V.startConfirmation(h.board, "ana@example.com", { kind: "post", type: "feature", title: "Export to CSV", details: "We close the books every month." });
    // Asking for a code posts nothing yet, so nobody is told yet.
    expect(await teamMail(h.board.id)).toEqual([]);

    const done = await V.confirmCode(h.board, "ana@example.com", code);
    expect(done.result).toMatchObject({ kind: "post", pending: false });
    const requestId = (done.result as { requestId: string }).requestId;
    expect((await db.query.requests.findFirst({ where: (r, { eq }) => eq(r.id, requestId) }))?.status).toBe("new");

    const rows = await teamMail(h.board.id);
    expect(rows.map((r) => r.to).sort()).toEqual([h.maya.email, h.sam.email].sort());
    for (const r of rows) {
      expect(r.subject).toBe("New request on Harbor: Export to CSV");
      // Through /admin/open, so someone on several boards lands on this one.
      expect(r.text).toContain(`https://app.example.test/admin/open?board=${h.board.id}&to=${encodeURIComponent(`/admin/requests?request=${requestId}`)}`);
      expect(r.text).toContain(`https://app.example.test/admin/open?board=${h.board.id}&to=${encodeURIComponent("/admin/settings#requests")}`);
      expect(r.text).toContain("An owner or admin can turn these emails off");
      expect(r.text).toContain("open for votes");
      expect(r.html).toContain("We close the books every month.");
      expect(r.visitorId).toBeNull();
      expect(r.headers["x-ductmap-about"]).toBe(` request:${requestId} `);
      // No Undo to wait for: due at once.
      expect(r.sendAfter.getTime() - r.createdAt.getTime()).toBeLessThan(1000);
    }
  });

  it("verified posting from a browser that's already confirmed emails the team the same way", async () => {
    const h = await board();
    const v = await visitor(h.board.id, `${unique()}@example.com`, null);
    const { requestId, pending } = await post(h.board, v.id, "Dark mode");
    expect(pending).toBe(false);
    const rows = await teamMail(h.board.id);
    expect(rows).toHaveLength(2);
    // Without a name, the author is the start of their email, as in the inbox.
    expect(rows[0].text).toContain(`${v.email.split("@")[0]} posted a new request on Harbor.`);
    expect(rows[0].text).toContain(requestId);
  });

  it("posting with approval: emails when it lands as pending, and not again when it's approved", async () => {
    const h = await board({ whoCanPost: "approve" });
    const v = await visitor(h.board.id);
    const { requestId, pending } = await post(h.board, v.id);
    expect(pending).toBe(true);
    const rows = await teamMail(h.board.id);
    expect(rows).toHaveLength(2);
    expect(rows[0].subject).toBe("New request to approve on Harbor: Export to CSV");
    expect(rows[0].text).toContain("waiting for your approval");

    expect(await ops.moveRequest(h.actor, { id: requestId, to: "approve" })).toMatchObject({ ok: true });
    expect(await teamMail(h.board.id)).toHaveLength(2);
  });

  it("sends nothing when the board turned it off", async () => {
    const h = await board({ notifyTeam: false });
    const v = await visitor(h.board.id);
    await post(h.board, v.id);
    expect(await teamMail(h.board.id)).toEqual([]);
  });

  it("skips a teammate who posted it themselves", async () => {
    const h = await board();
    // Sam posts on his own board's page, with his account's address in other case.
    const v = await visitor(h.board.id, h.sam.email.toUpperCase(), "Sam");
    await post(h.board, v.id);
    const rows = await teamMail(h.board.id);
    expect(rows.map((r) => r.to)).toEqual([h.maya.email]);
  });

  it("never emails other boards' teams, or people only invited", async () => {
    const h = await board();
    const other = await board();
    await db.insert(schema.invites).values({
      boardId: h.board.id,
      email: `invited-${unique()}@example.com`,
      tokenHash: unique(),
      expiresAt: new Date(Date.now() + 86_400_000),
    });
    const v = await visitor(h.board.id);
    await post(h.board, v.id);
    expect((await teamMail(h.board.id)).map((r) => r.to).sort()).toEqual([h.maya.email, h.sam.email].sort());
    expect(await teamMail(other.board.id)).toEqual([]);
  });

  it("keeps the visitor's post when the team's email can't be queued", async () => {
    const h = await board();
    const v = await visitor(h.board.id);
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    failTeamMail.on = true;
    try {
      const { requestId } = await post(h.board, v.id);
      expect(await db.query.requests.findFirst({ where: (r, { eq }) => eq(r.id, requestId) })).toMatchObject({ status: "new" });
      expect(quiet).toHaveBeenCalledWith(expect.stringMatching(/new-request email/), expect.any(Error));
    } finally {
      failTeamMail.on = false;
      quiet.mockRestore();
    }
    expect(await teamMail(h.board.id)).toEqual([]);
  });

  /* ---------- delete ---------- */

  const aboutRequest = (boardId: string, requestId: string) =>
    db
      .select()
      .from(schema.outbox)
      .where(D.and(D.eq(schema.outbox.boardId, boardId), D.sql`strpos(${schema.outbox.headers}->>'x-ductmap-about', ${` request:${requestId} `}) > 0`));

  it("deletes a request with its votes and history, stops its queued email, and keeps the item it's on", async () => {
    const h = await board();
    const ana = await visitor(h.board.id);
    const ben = await visitor(h.board.id, `${unique()}@example.com`, "Ben");
    const { requestId } = await post(h.board, ana.id);
    await V.setVote(h.board, ben.id, "request", requestId, true);
    // Another request's email, which has to survive.
    const other = await post(h.board, ben.id, "Something else");

    // Accepted onto a new item, with "Also email them today": voters copied onto the item, emails queued.
    const accepted = await ops.acceptRequest(h.actor, { id: requestId, notify: true, target: { mode: "create", title: "CSV export", type: "feature", statusId: h.planned.id } });
    expect(accepted.ok).toBe(true);
    const itemId = (accepted as { itemId: string }).itemId;
    expect((await aboutRequest(h.board.id, requestId)).map((r) => r.kind).sort()).toEqual(["new_request", "new_request", "planned", "planned"]);
    tags.updated.length = 0;

    const res = await ops.deleteRequest(h.actor, { id: requestId });
    expect(res).toEqual({ ok: true, title: "Export to CSV", votes: 2, duplicates: 0 });

    expect(await db.query.requests.findFirst({ where: (r, { eq }) => eq(r.id, requestId) })).toBeUndefined();
    expect(await db.select().from(schema.votes).where(D.eq(schema.votes.requestId, requestId))).toEqual([]);
    expect(await db.select().from(schema.activity).where(D.eq(schema.activity.requestId, requestId))).toEqual([]);

    // The team's emails about it are cancelled. "It's on the roadmap" is about the item too, which stays, so it goes.
    const after = await aboutRequest(h.board.id, requestId);
    expect(after.filter((r) => r.kind === "new_request").every((r) => r.cancelledAt && !r.sentAt)).toBe(true);
    expect(after.filter((r) => r.kind === "planned").every((r) => !r.cancelledAt)).toBe(true);
    const others = await aboutRequest(h.board.id, other.requestId);
    expect(others).toHaveLength(2);
    expect(others.every((r) => !r.cancelledAt)).toBe(true);

    // The item stays, with the votes copied onto it.
    expect(await db.query.items.findFirst({ where: (i, { eq }) => eq(i.id, itemId) })).toMatchObject({ title: "CSV export" });
    expect(await db.select().from(schema.votes).where(D.eq(schema.votes.itemId, itemId))).toHaveLength(2);

    // The board's history says who deleted which request; the title is gone with it.
    const [line] = await db
      .select()
      .from(schema.activity)
      .where(D.and(D.eq(schema.activity.boardId, h.board.id), D.eq(schema.activity.kind, "request.deleted")));
    expect(line).toMatchObject({ actorId: h.maya.id, requestId: null, data: { id: requestId, status: "accepted", votes: 2, stopped: 2, duplicates: 0 } });
    expect(JSON.stringify(line.data)).not.toContain("Export to CSV");

    // The public page and the admin refresh.
    expect(tags.updated).toEqual([`board:${h.board.id}`]);
  });

  it("deletes a request whatever its status", async () => {
    const h = await board();
    const statuses = ["pending", "new", "review", "declined", "accepted", "merged"] as const;
    const made = await db
      .insert(schema.requests)
      .values(statuses.map((status) => ({ boardId: h.board.id, title: `A ${status} one`, status })))
      .returning();
    for (const r of made) expect(await ops.deleteRequest(h.actor, { id: r.id })).toMatchObject({ ok: true });
    expect(await db.select().from(schema.requests).where(D.eq(schema.requests.boardId, h.board.id))).toEqual([]);
  });

  it("takes the requests merged into it along, down the chain, with their queued email", async () => {
    const h = await board();
    const v = await visitor(h.board.id);
    const [x, a, b, keep] = await db
      .insert(schema.requests)
      .values(["Copy of a copy", "Copy", "Original", "Unrelated"].map((title) => ({ boardId: h.board.id, title, status: "new" as const, authorId: v.id })))
      .returning();
    // x went into a, then a into b: x's and a's votes are all on b now.
    expect(await ops.mergeRequest(h.actor, { id: x.id, targetId: a.id })).toMatchObject({ ok: true });
    expect(await ops.mergeRequest(h.actor, { id: a.id, targetId: b.id })).toMatchObject({ ok: true });
    expect((await aboutRequest(h.board.id, a.id)).length).toBeGreaterThan(0);

    expect(await ops.deleteRequest(h.actor, { id: b.id })).toMatchObject({ ok: true, duplicates: 2 });
    const left = await db.select().from(schema.requests).where(D.eq(schema.requests.boardId, h.board.id));
    expect(left.map((r) => r.id)).toEqual([keep.id]);
    expect((await aboutRequest(h.board.id, a.id)).every((r) => r.cancelledAt)).toBe(true);
  });

  it("moves the requests merged into it on to where it was merged, and won't undo a merge into it", async () => {
    const h = await board();
    const [a, b, c] = await db
      .insert(schema.requests)
      .values(["Copy", "Middle", "Original"].map((title) => ({ boardId: h.board.id, title, status: "new" as const })))
      .returning();
    const aIntoB = await ops.mergeRequest(h.actor, { id: a.id, targetId: b.id });
    expect(await ops.mergeRequest(h.actor, { id: b.id, targetId: c.id })).toMatchObject({ ok: true });

    expect(await ops.deleteRequest(h.actor, { id: b.id })).toMatchObject({ ok: true, duplicates: 0 });
    expect(await db.query.requests.findFirst({ where: (r, { eq }) => eq(r.id, a.id) })).toMatchObject({ status: "merged", mergedIntoId: c.id });

    // Undoing a → b would bring a back without the votes that moved to b: refused, and a stays as it is.
    session.user = { id: h.maya.id, email: h.maya.email, name: h.maya.name, image: null };
    try {
      const undone = await undoDecision(h.board.id, (aIntoB as { undo: string }).undo);
      expect(undone).toEqual({ ok: false, error: "The request it was merged into was deleted, so this merge can’t be undone." });
    } finally {
      session.user = null;
    }
    expect(await db.query.requests.findFirst({ where: (r, { eq }) => eq(r.id, a.id) })).toMatchObject({ status: "merged", mergedIntoId: c.id });
  });

  it("can't delete another board's request, or one that's already gone", async () => {
    const h = await board();
    const other = await board();
    const [r] = await db.insert(schema.requests).values({ boardId: other.board.id, title: "Not yours", status: "new" }).returning();
    await expect(ops.deleteRequest(h.actor, { id: r.id })).rejects.toThrow(/That request is gone/);
    expect(await db.query.requests.findFirst({ where: (x, { eq }) => eq(x.id, r.id) })).toBeDefined();
    expect(await ops.deleteRequest(other.actor, { id: r.id })).toMatchObject({ ok: true });
    await expect(ops.deleteRequest(other.actor, { id: r.id })).rejects.toThrow(/That request is gone/);
    expect(tags.updated).toEqual([`board:${other.board.id}`]);
  });

  /* ---------- after a delete: nothing queued, nothing logged, no error ---------- */

  const mail = (to: string, requestId: string, boardId: string) => ({ kind: "declined", to, subject: "s", html: "h", text: "t", boardId, about: [`request:${requestId}`] });

  it("queues nothing about a request that's gone, from any of the paths that email about one", async () => {
    const h = await board({ whoCanPost: "approve" });
    const v = await visitor(h.board.id);
    const { requestId } = await post(h.board, v.id);
    await ops.deleteRequest(h.actor, { id: requestId });
    const before = (await db.select().from(schema.outbox).where(D.eq(schema.outbox.boardId, h.board.id))).length;

    expect(await N.enqueueAboutRequests(h.board.id, [requestId], [mail("late@example.com", requestId, h.board.id)])).toBe(0);
    expect(await N.notifyTeamOfRequest(h.board, requestId)).toBe(0);
    expect(await N.notifyDeclined(h.board, { requestId, reason: "No", by: null, group: unique() })).toBe(0);
    expect(await N.notifyReply(h.board, { requestId, text: "Hi", by: { name: "Maya", email: null }, group: unique() })).toBe(0);
    expect((await db.select().from(schema.outbox).where(D.eq(schema.outbox.boardId, h.board.id))).length).toBe(before);

    // A decision's history line, written after its own transaction, is skipped instead of failing the decision.
    await expect(A.logActivity(h.actor, { requestId }, "request.declined", {})).resolves.toBeUndefined();
    expect(await db.select().from(schema.activity).where(D.eq(schema.activity.requestId, requestId))).toEqual([]);
  });

  it("an email queued while a delete holds the request waits for it, then queues nothing", async () => {
    const h = await board();
    const v = await visitor(h.board.id);
    const { requestId } = await post(h.board, v.id);
    let locked!: () => void;
    let release!: () => void;
    const holding = new Promise<void>((r) => (locked = r));
    const go = new Promise<void>((r) => (release = r));
    // What deleteRequest does, paused between taking the lock and finishing.
    const deleting = db.transaction(async (tx) => {
      await tx.select({ id: schema.requests.id }).from(schema.requests).where(D.eq(schema.requests.id, requestId)).for("update");
      locked();
      await go;
      await tx.delete(schema.requests).where(D.eq(schema.requests.id, requestId));
      await O.cancelAbout(h.board.id, [`request:${requestId}`], { tx });
    });
    await holding;
    let settled = false;
    const queuing = N.enqueueAboutRequests(h.board.id, [requestId], [mail("racer@example.com", requestId, h.board.id)]).finally(() => (settled = true));
    await new Promise((r) => setTimeout(r, 200));
    expect(settled).toBe(false);
    release();
    await deleting;
    expect(await queuing).toBe(0);
    expect(await db.select().from(schema.outbox).where(D.eq(schema.outbox.to, "racer@example.com"))).toEqual([]);
  });

  it("a vote whose row can't land (a foreign key gone mid-way) is told the idea is gone, not a server error", async () => {
    const h = await board();
    const v = await visitor(h.board.id);
    const { requestId } = await post(h.board, v.id);
    // The request passes the check; the vote's other foreign key, the visitor, doesn't exist: the same 23503 a request
    // deleted between the check and the insert gives.
    const ghost = (await import("node:crypto")).randomUUID();
    await expect(V.setVote(h.board, ghost, "request", requestId, true)).rejects.toMatchObject({ message: "That idea isn’t open for votes any more.", code: "gone" });
  });

  it("cancelAbout leaves sent email alone, and takes a ref as it is", async () => {
    const h = await board();
    const id = unique();
    await O.enqueue([
      { ...mail("sent@example.com", id, h.board.id), group: id },
      { ...mail("waiting@example.com", id, h.board.id), group: id },
    ]);
    await db.update(schema.outbox).set({ sentAt: new Date() }).where(D.and(D.eq(schema.outbox.group, id), D.eq(schema.outbox.to, "sent@example.com")));
    // A wildcard in a ref matches nothing.
    expect(await O.cancelAbout(h.board.id, ["request:%"])).toBe(0);
    expect(await O.cancelAbout(h.board.id, [`request:${id}`])).toBe(1);
    const rows = await db.select().from(schema.outbox).where(D.eq(schema.outbox.group, id));
    expect(rows.find((r) => r.to === "sent@example.com")).toMatchObject({ cancelledAt: null });
    expect(rows.find((r) => r.to === "waiting@example.com")?.cancelledAt).toBeTruthy();
  });
});
