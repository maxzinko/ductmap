/**
 * Database tests for the admin's current board. The `ductmap_board` cookie is only a preference: a cookie that names
 * someone else's board never gives access to it, and a change only goes ahead for the board the page was showing.
 * They run only when TEST_DATABASE_URL points at a throwaway Postgres with the migrations applied (`npm run test:db`
 * makes one), and are skipped otherwise.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { TeamUser } from "./session";

const url = process.env.TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url;
process.env.AUTH_SECRET ??= "admin-db-test-secret-0123456789abcdef";

// The request: who is signed in and what the browser's board cookie says.
const request = vi.hoisted(() => ({ user: null as TeamUser | null, cookie: undefined as string | undefined, set: [] as string[] }));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (name === "ductmap_board" && request.cookie !== undefined ? { name, value: request.cookie } : undefined),
    set: (name: string, value: string) => {
      if (name === "ductmap_board") request.set.push(value);
    },
  }),
  headers: async () => new Headers(),
}));
vi.mock("next/cache", () => ({ updateTag: () => {}, revalidateTag: () => {} }));
vi.mock("./session", async (real) => ({ ...(await real<typeof import("./session")>()), currentUser: async () => request.user }));

const SWITCHED = /You switched boards in another tab/;
const NOT_ON = /not on this board’s team/;

describe.runIf(!!url)("the admin's current board (database)", () => {
  // Imported after DATABASE_URL is set, so the pool connects to the test database.
  let db: typeof import("@/db")["db"];
  let schema: typeof import("@/db")["schema"];
  let A: typeof import("./admin");
  let switchBoard: typeof import("@/app/admin/actions")["switchBoard"];
  let S: typeof import("@/app/admin/settings/actions");
  let R: typeof import("@/app/admin/roadmap/actions");
  let C: typeof import("@/app/admin/changelog/actions");
  let D: typeof import("drizzle-orm");

  const unique = () => `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

  async function user(name: string): Promise<TeamUser> {
    const [u] = await db.insert(schema.users).values({ name, email: `${unique()}@example.com`, emailVerified: true }).returning();
    return { id: u.id, email: u.email, name: u.name, image: null };
  }
  async function board(name: string, member: TeamUser, role: "owner" | "admin" | "editor" = "owner") {
    const { DEFAULT_STATUSES } = await import("@/db/defaults");
    const [b] = await db.insert(schema.boards).values({ slug: unique(), name }).returning();
    await db.insert(schema.statuses).values(DEFAULT_STATUSES.map((s, position) => ({ boardId: b.id, position, ...s })));
    await db.insert(schema.members).values({ boardId: b.id, userId: member.id, role });
    return b;
  }
  const membersOf = (boardId: string) => db.query.members.findMany({ where: (m, { eq }) => eq(m.boardId, boardId) });
  const firstStatus = async (boardId: string) => (await db.query.statuses.findFirst({ where: (s, { eq }) => eq(s.boardId, boardId) }))!.id;

  let maya: TeamUser;
  let sam: TeamUser;
  let mayaFirst: Awaited<ReturnType<typeof board>>;
  let mayaSecond: Awaited<ReturnType<typeof board>>;
  let samsBoard: Awaited<ReturnType<typeof board>>;

  beforeAll(async () => {
    ({ db, schema } = await import("@/db"));
    A = await import("./admin");
    ({ switchBoard } = await import("@/app/admin/actions"));
    S = await import("@/app/admin/settings/actions");
    R = await import("@/app/admin/roadmap/actions");
    C = await import("@/app/admin/changelog/actions");
    D = await import("drizzle-orm");
    maya = await user("Maya");
    sam = await user("Sam");
    mayaFirst = await board("Harbor", maya);
    mayaSecond = await board("Lantern", maya, "editor");
    samsBoard = await board("Sam's secret board", sam);
  });

  function as(u: TeamUser, cookie?: string) {
    request.user = u;
    request.cookie = cookie;
    request.set = [];
  }

  /* ---------- picking the board for a page ---------- */

  it("uses the board the cookie names when the user is on its team", async () => {
    as(maya, mayaSecond.id);
    const scope = await A.adminScope();
    expect(scope?.board.id).toBe(mayaSecond.id);
    expect(scope?.role).toBe("editor");
    expect(scope?.boards.map((b) => b.board.name)).toEqual(["Harbor", "Lantern"]);
  });

  it("falls back to the user's own first board when the cookie is forged to someone else's", async () => {
    as(maya, samsBoard.id);
    const scope = await A.adminScope();
    expect(scope?.board.id).toBe(mayaFirst.id);
    expect(scope?.role).toBe("owner");
    expect(scope?.boards.map((b) => b.board.id)).not.toContain(samsBoard.id);
  });

  it("falls back for a cookie that isn't a board at all", async () => {
    as(maya, "not-a-board");
    expect((await A.adminScope())?.board.id).toBe(mayaFirst.id);
    as(maya, "00000000-0000-4000-8000-000000000000");
    expect((await A.adminScope())?.board.id).toBe(mayaFirst.id);
  });

  /* ---------- changes go only to the board the page was showing ---------- */

  it("lets a change through for the board the page shows", async () => {
    as(maya, mayaSecond.id);
    expect((await A.forBoard("editor", mayaSecond.id)).board.id).toBe(mayaSecond.id);
  });

  it("refuses a change from a tab still showing the board before a switch", async () => {
    // The tab loaded Harbor; another tab switched this browser to Lantern.
    as(maya, mayaSecond.id);
    await expect(A.forBoard("editor", mayaFirst.id)).rejects.toThrow(SWITCHED);
    const r = await R.quickAdd(mayaFirst.id, { title: "Lands on the wrong board", statusId: await firstStatus(mayaSecond.id), type: "feature" });
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(SWITCHED) });
    const saved = await C.savePost(mayaFirst.id, null, { title: "Autosaved draft", body: "", version: "", tags: [], items: [], art: { kind: "none", color: "violet", seed: 1 } });
    expect(saved).toMatchObject({ ok: false, error: expect.stringMatching(SWITCHED) });
    const items = await db.query.items.findMany({ where: (i, { inArray }) => inArray(i.boardId, [mayaFirst.id, mayaSecond.id]) });
    expect(items.map((i) => i.title)).not.toContain("Lands on the wrong board");
    const posts = await db.query.posts.findMany({ where: (p, { inArray }) => inArray(p.boardId, [mayaFirst.id, mayaSecond.id]) });
    expect(posts.map((p) => p.title)).not.toContain("Autosaved draft");
  });

  it("refuses a change for a board the user isn't on, even with the cookie pointing at it", async () => {
    as(maya, samsBoard.id);
    await expect(A.forBoard("editor", samsBoard.id)).rejects.toThrow(NOT_ON);
    expect(await S.saveSettings(samsBoard.id, { general: { name: "Taken over" } } as never)).toMatchObject({ ok: false, error: expect.stringMatching(NOT_ON) });
    expect(await S.deleteBoard(samsBoard.id, "Sam's secret board")).toMatchObject({ ok: false });
    expect((await db.query.boards.findFirst({ where: (b, { eq }) => eq(b.id, samsBoard.id) }))?.name).toBe("Sam's secret board");
  });

  it("refuses a team change in a tab whose board the user was taken off, instead of using their first board", async () => {
    // Maya is an admin on Beacon; Robin is on both Beacon and Harbor. She's taken off Beacon while its tab is open.
    const robin = await user("Robin");
    const beacon = await board("Beacon", sam);
    await db.insert(schema.members).values([
      { boardId: beacon.id, userId: maya.id, role: "admin" },
      { boardId: beacon.id, userId: robin.id, role: "editor" },
      { boardId: mayaFirst.id, userId: robin.id, role: "editor" },
    ]);
    as(maya, beacon.id);
    expect((await A.forBoard("admin", beacon.id)).board.id).toBe(beacon.id);
    await db.delete(schema.members).where(D.and(D.eq(schema.members.boardId, beacon.id), D.eq(schema.members.userId, maya.id)));

    // Her cookie now falls back to Harbor for pages, but the Beacon tab's actions don't follow it there.
    expect((await A.adminScope())?.board.id).toBe(mayaFirst.id);
    expect(await S.removeMember(beacon.id, robin.id)).toMatchObject({ ok: false, error: expect.stringMatching(NOT_ON) });
    expect(await S.transferOwnership(beacon.id, robin.id)).toMatchObject({ ok: false, error: expect.stringMatching(NOT_ON) });
    expect((await membersOf(mayaFirst.id)).find((m) => m.userId === robin.id)?.role).toBe("editor");
    expect((await membersOf(mayaFirst.id)).find((m) => m.userId === maya.id)?.role).toBe("owner");
  });

  it("checks the role on the board actually in use", async () => {
    // Maya is an editor on Lantern: owner-only actions refuse there, even though she owns Harbor.
    as(maya, mayaSecond.id);
    await expect(A.forBoard("owner", mayaSecond.id)).rejects.toThrow(/Only the owner/);
  });

  it("tells someone taken off every board so, not that their session ended", async () => {
    const lee = await user("Lee");
    as(lee);
    await expect(A.forBoard("editor", mayaFirst.id)).rejects.toThrow(/not on any board’s team any more/);
    request.user = null;
    await expect(A.forBoard("editor", mayaFirst.id)).rejects.toThrow(/session ended/);
  });

  /* ---------- Undo tokens work once ---------- */

  it("puts a removed teammate back once, however often Undo is sent", async () => {
    const kai = await user("Kai");
    await db.insert(schema.members).values({ boardId: mayaFirst.id, userId: kai.id, role: "editor" });
    as(maya, mayaFirst.id);
    const removed = await S.removeMember(mayaFirst.id, kai.id);
    if (!removed.ok) throw new Error(removed.error);
    expect(await S.restoreMember(mayaFirst.id, removed.undo)).toEqual({ ok: true });
    // Removed again later: the old token doesn't bring them back a second time.
    await S.removeMember(mayaFirst.id, kai.id);
    expect(await S.restoreMember(mayaFirst.id, removed.undo)).toMatchObject({ ok: false, error: expect.stringMatching(/undone already/) });
    expect((await membersOf(mayaFirst.id)).some((m) => m.userId === kai.id)).toBe(false);
    // And a token for one board does nothing on another.
    as(maya, mayaSecond.id);
    expect(await S.restoreMember(mayaSecond.id, removed.undo)).toMatchObject({ ok: false });
  });

  it("brings a cancelled invite back once", async () => {
    as(maya, mayaFirst.id);
    const email = `${unique()}@example.com`;
    await db.insert(schema.invites).values({ boardId: mayaFirst.id, email, role: "editor", tokenHash: "a".repeat(63) + "b", expiresAt: new Date(Date.now() + 86_400_000) });
    const row = (await db.query.invites.findFirst({ where: (i, { eq }) => eq(i.email, email) }))!;
    const revoked = await S.revokeInvite(mayaFirst.id, row.id);
    if (!revoked.ok) throw new Error(revoked.error);
    expect(revoked.undo).not.toContain(row.tokenHash);
    expect(await S.restoreInvite(mayaFirst.id, revoked.undo)).toEqual({ ok: true });
    await S.revokeInvite(mayaFirst.id, row.id);
    expect(await S.restoreInvite(mayaFirst.id, revoked.undo)).toMatchObject({ ok: false, error: expect.stringMatching(/undone already/) });
    expect(await db.query.invites.findFirst({ where: (i, { eq }) => eq(i.id, row.id) })).toBeUndefined();
  });

  /* ---------- switching ---------- */

  it("won't switch to a board the user isn't on, and doesn't set the cookie", async () => {
    as(maya, mayaFirst.id);
    expect(await switchBoard(samsBoard.id)).toMatchObject({ ok: false });
    expect(request.set).toEqual([]);
    expect(await switchBoard("not-a-uuid")).toMatchObject({ ok: false });
    expect(request.set).toEqual([]);
  });

  it("switches to a board the user is on", async () => {
    as(maya, mayaFirst.id);
    expect(await switchBoard(mayaSecond.id)).toEqual({ ok: true });
    expect(request.set).toEqual([mayaSecond.id]);
  });

  /* ---------- links from emails: /admin/open ---------- */

  async function open(query: string) {
    const { GET } = await import("@/app/admin/open/route");
    const res = await GET(new Request(`http://localhost/admin/open?${query}`));
    return { status: res.status, to: res.headers.get("location")?.replace(/^https?:\/\/[^/]+/, "") };
  }

  it("opens an email's link on the board it's about, when the user is on its team", async () => {
    as(maya, mayaFirst.id);
    const r = await open(`board=${mayaSecond.id}&to=${encodeURIComponent("/admin/requests?request=abc")}`);
    expect(r).toEqual({ status: 303, to: "/admin/requests?request=abc" });
    expect(request.set).toEqual([mayaSecond.id]);
    expect((await open(`board=${mayaFirst.id}&to=${encodeURIComponent("/admin/settings#requests")}`)).to).toBe("/admin/settings#requests");
  });

  it("never switches to a board the user isn't on, and only opens admin pages", async () => {
    as(maya, mayaFirst.id);
    expect(await open(`board=${samsBoard.id}&to=${encodeURIComponent("/admin/requests")}`)).toEqual({ status: 303, to: "/admin/requests" });
    expect(await open(`board=not-a-uuid&to=${encodeURIComponent("/admin/requests")}`)).toEqual({ status: 303, to: "/admin/requests" });
    expect(request.set).toEqual([]);
    for (const to of ["https://evil.example/admin", "//evil.example/admin", "/requests", "/admin/open?board=x"])
      expect((await open(`board=${mayaSecond.id}&to=${encodeURIComponent(to)}`)).to).toBe("/admin");
    request.user = null;
    request.set = [];
    expect((await open(`board=${mayaSecond.id}&to=${encodeURIComponent("/admin/requests")}`)).to).toBe("/admin/requests");
    expect(request.set).toEqual([]);
  });

  it("won't switch anything for someone signed out", async () => {
    request.user = null;
    request.set = [];
    expect(await switchBoard(mayaFirst.id)).toMatchObject({ ok: false, error: expect.stringMatching(/Sign in/) });
    expect(request.set).toEqual([]);
    expect(await A.adminScope()).toBeNull();
  });
});
