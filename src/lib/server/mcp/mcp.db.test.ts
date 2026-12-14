/**
 * Database tests for the MCP server and its API keys: a key reaches its own board only, a read-only key can't
 * write, a revoked key (or one whose maker left the team) stops at once, and an agent's changes go through the
 * admin's own logic, emails included. Requests go through `handleMcp`, the route's whole path (auth, limits, the
 * SDK), driven by the official MCP client.
 * They run only when TEST_DATABASE_URL points at a throwaway Postgres with the migrations applied (`npm run test:db`
 * makes one), and are skipped otherwise.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { TeamUser } from "../session";

const url = process.env.TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url;
process.env.AUTH_SECRET ??= "mcp-db-test-secret-0123456789abcdef";
delete process.env.DUCTMAP_MODE;

// The admin side (for comparing with what a teammate's change does): who is signed in, and their board cookie.
const request = vi.hoisted(() => ({ user: null as TeamUser | null, cookie: undefined as string | undefined }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (name === "ductmap_board" && request.cookie !== undefined ? { name, value: request.cookie } : undefined),
    set: () => {},
  }),
  headers: async () => new Headers(),
}));
// Cache tags an agent's change expired (it can only use revalidateTag).
const revalidated = vi.hoisted(() => [] as string[]);
vi.mock("next/cache", () => ({ updateTag: () => {}, revalidateTag: (tag: string) => void revalidated.push(tag) }));
vi.mock("../session", async (real) => ({ ...(await real<typeof import("../session")>()), currentUser: async () => request.user }));

type ToolResult = { content: { type: string; text: string }[]; isError?: boolean };

describe.runIf(!!url)("the MCP server (database)", () => {
  let db: typeof import("@/db")["db"];
  let schema: typeof import("@/db")["schema"];
  let D: typeof import("drizzle-orm");
  let H: typeof import("./handler");
  let K: typeof import("../agents");
  let R: typeof import("@/app/admin/roadmap/actions");
  let Client: typeof import("@modelcontextprotocol/client")["Client"];
  let Transport: typeof import("@modelcontextprotocol/client")["StreamableHTTPClientTransport"];

  const unique = () => `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

  async function user(name: string): Promise<TeamUser> {
    const [u] = await db.insert(schema.users).values({ name, email: `${unique()}@example.com`, emailVerified: true }).returning();
    return { id: u.id, email: u.email, name: u.name, image: null };
  }

  /** A board with the default statuses, an owner, an item, a request and a draft post. */
  async function board(name: string, owner: TeamUser) {
    const { DEFAULT_STATUSES } = await import("@/db/defaults");
    const [b] = await db.insert(schema.boards).values({ slug: unique(), name }).returning();
    const sts = await db.insert(schema.statuses).values(DEFAULT_STATUSES.map((s, position) => ({ boardId: b.id, position, ...s }))).returning();
    await db.insert(schema.members).values({ boardId: b.id, userId: owner.id, role: "owner" });
    const [item] = await db.insert(schema.items).values({ boardId: b.id, statusId: sts[0].id, title: `${name} item` }).returning();
    const [req] = await db.insert(schema.requests).values({ boardId: b.id, title: `${name} request`, status: "new" }).returning();
    const [req2] = await db.insert(schema.requests).values({ boardId: b.id, title: `${name} second request`, status: "new" }).returning();
    const [post] = await db.insert(schema.posts).values({ boardId: b.id, title: `${name} post`, body: "Hello" }).returning();
    const status = (kind: string) => sts.find((s) => s.kind === kind)!;
    return { board: b, owner, item, req, req2, post, status };
  }

  async function key(b: Awaited<ReturnType<typeof board>>, scope: "read" | "write", name = "Claude") {
    return (await K.createKey({ board: b.board, user: b.owner }, { name: `${name} ${unique()}`, scope })).key;
  }

  const send = (u: string | URL, init?: RequestInit) => H.handleMcp(new Request(u, init));

  async function connect(token: string) {
    const client = new Client({ name: "test", version: "1.0.0" });
    await client.connect(new Transport(new URL("http://localhost/api/mcp"), { requestInit: { headers: { Authorization: `Bearer ${token}` } }, fetch: send }));
    const call = async (name: string, args: Record<string, unknown> = {}) => (await client.callTool({ name, arguments: args })) as ToolResult;
    const data = async (name: string, args: Record<string, unknown> = {}) => {
      const r = await call(name, args);
      if (r.isError) throw new Error(`${name} failed: ${r.content[0].text}`);
      return JSON.parse(r.content[0].text);
    };
    return { client, call, data };
  }

  /** A raw JSON-RPC initialize, for checking what the HTTP layer answers. */
  const initialize = (token?: string) =>
    send("http://localhost/api/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } }),
    });

  let A: Awaited<ReturnType<typeof board>>;
  let B: Awaited<ReturnType<typeof board>>;

  beforeAll(async () => {
    ({ db, schema } = await import("@/db"));
    D = await import("drizzle-orm");
    H = await import("./handler");
    K = await import("../agents");
    R = await import("@/app/admin/roadmap/actions");
    ({ Client, StreamableHTTPClientTransport: Transport } = await import("@modelcontextprotocol/client"));
    A = await board("Harbor", await user("Maya"));
    B = await board("Lantern", await user("Sam"));
  });

  it("stores only the key's hash and a short prefix", async () => {
    const k = await key(A, "read");
    const row = await db.query.apiKeys.findFirst({ where: (t, { eq }) => eq(t.prefix, k.slice(0, 16)) });
    expect(row).toBeDefined();
    expect(JSON.stringify(row)).not.toContain(k.slice(16));
    expect(row!.boardId).toBe(A.board.id);
    expect(row!.createdById).toBe(A.owner.id);
  });

  it("refuses requests without a working key, with a sentence", async () => {
    const k = await key(A, "read");
    // No key, not a key, the right prefix with a wrong secret, and the key in the wrong case.
    for (const bad of [undefined, "nonsense", k.slice(0, -1) + (k.endsWith("0") ? "1" : "0"), k.toUpperCase()]) {
      const res = await initialize(bad);
      expect(res.status).toBe(401);
      expect((await res.json()).error.message).toMatch(/API key|Authorization/);
    }
    expect((await initialize(k)).status).toBe(200);
  });

  it("lists the tools and reads the key's own board", async () => {
    const { client, data } = await connect(await key(A, "read"));
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(
      expect.arrayContaining(["get_board", "list_items", "get_item", "list_requests", "get_request", "list_posts", "search", "create_item", "move_item", "accept_request", "decline_request", "delete_request", "publish_post", "get_settings", "update_settings"]),
    );
    const b = await data("get_board");
    expect(b.board.name).toBe("Harbor");
    expect(b.statuses.map((s: { kind: string }) => s.kind)).toEqual(["backlog", "planned", "progress", "done"]);
    const items = await data("list_items");
    expect(items.items.map((i: { title: string }) => i.title)).toContain("Harbor item");
    expect(items.items.map((i: { title: string }) => i.title)).not.toContain("Lantern item");
    const found = await data("search", { query: "item" });
    expect(found.items.every((i: { title: string }) => i.title.startsWith("Harbor"))).toBe(true);
    const reqs = await data("list_requests", { status: "all" });
    expect(reqs.requests.every((r: { title: string }) => r.title.startsWith("Harbor"))).toBe(true);
    await client.close();
  });

  it("never lets a key for board A read or change board B's items, requests or posts", async () => {
    const { client, call } = await connect(await key(A, "write"));
    const refused = async (name: string, args: Record<string, unknown>) => {
      const r = await call(name, args);
      expect(r.isError, `${name} should be refused`).toBe(true);
      expect(r.content[0].text).not.toMatch(/Lantern/);
    };
    await refused("get_item", { id: B.item.id });
    await refused("get_request", { id: B.req.id });
    await refused("get_post", { id: B.post.id });
    await refused("update_item", { id: B.item.id, title: "Taken over" });
    await refused("move_item", { id: B.item.id, status: "done" });
    await refused("archive_item", { id: B.item.id });
    await refused("create_item", { title: "Sneaky", status: B.status("planned").id });
    await refused("accept_request", { id: B.req.id, new_item: {} });
    await refused("accept_request", { id: A.req.id, item_id: B.item.id });
    await refused("merge_request", { id: A.req2.id, into: B.req.id });
    await refused("merge_request", { id: B.req2.id, into: B.req.id });
    await refused("decline_request", { id: B.req.id, reason: "No" });
    await refused("delete_request", { id: B.req.id });
    await refused("reply_to_request", { id: B.req.id, reply: "Hi" });
    await refused("mark_under_review", { id: B.req.id });
    await refused("update_post", { id: B.post.id, title: "Taken over" });
    await refused("publish_post", { id: B.post.id });

    // A post on A that tries to link B's item ends up linking nothing of B's.
    const drafted = await call("draft_post", { title: "Linking across", item_ids: [B.item.id] });
    expect(drafted.isError).toBeFalsy();
    const draft = JSON.parse(drafted.content[0].text);
    expect(draft.post.items).toEqual([]);
    const links = await db.select().from(schema.postItems).where(D.eq(schema.postItems.itemId, B.item.id));
    expect(links).toEqual([]);

    // Board B is exactly as it was.
    const bItem = await db.query.items.findFirst({ where: (t, { eq }) => eq(t.id, B.item.id) });
    expect(bItem).toMatchObject({ title: "Lantern item", statusId: B.status("backlog").id, archivedAt: null });
    const bReqs = await db.query.requests.findMany({ where: (t, { eq }) => eq(t.boardId, B.board.id) });
    expect(bReqs.map((r) => [r.status, r.reply])).toEqual([
      ["new", null],
      ["new", null],
    ]);
    expect((await db.query.posts.findFirst({ where: (t, { eq }) => eq(t.id, B.post.id) }))).toMatchObject({ title: "Lantern post", status: "draft" });
    expect(await db.query.items.findMany({ where: (t, { and, eq }) => and(eq(t.boardId, B.board.id), eq(t.title, "Sneaky")) })).toEqual([]);
    const bHistory = await db.select().from(schema.activity).where(D.eq(schema.activity.boardId, B.board.id));
    expect(bHistory).toEqual([]);
    await client.close();
  });

  it("refuses every change from a read-only key, and changes nothing", async () => {
    const { client, call, data } = await connect(await key(A, "read"));
    const before = await db.query.items.findFirst({ where: (t, { eq }) => eq(t.id, A.item.id) });
    for (const [name, args] of [
      ["create_item", { title: "From a read key" }],
      ["update_item", { id: A.item.id, title: "Renamed" }],
      ["move_item", { id: A.item.id, status: "done" }],
      ["archive_item", { id: A.item.id }],
      ["decline_request", { id: A.req.id, reason: "No" }],
      ["delete_request", { id: A.req.id }],
      ["reply_to_request", { id: A.req.id, reply: "Hi" }],
      ["draft_post", { title: "Nope" }],
      ["publish_post", { id: A.post.id }],
      ["update_settings", { name: "Renamed" }],
    ] as const) {
      const r = await call(name, args);
      expect(r.isError, name).toBe(true);
      expect(r.content[0].text).toMatch(/read-only/);
    }
    expect(await db.query.items.findFirst({ where: (t, { eq }) => eq(t.id, A.item.id) })).toEqual(before);
    expect(await db.query.items.findMany({ where: (t, { eq }) => eq(t.title, "From a read key") })).toEqual([]);
    expect(await db.query.requests.findFirst({ where: (t, { eq }) => eq(t.id, A.req.id) })).toBeDefined();
    expect((await data("get_item", { id: A.item.id })).title).toBe(before!.title);
    expect((await db.query.boards.findFirst({ where: (t, { eq }) => eq(t.id, A.board.id) }))!.name).toBe("Harbor");
    await client.close();
  });

  it("stops a revoked key at once, even mid-session", async () => {
    const k = await key(A, "write");
    const { client, call, data } = await connect(k);
    expect((await data("get_board")).board.name).toBe("Harbor");
    const row = await db.query.apiKeys.findFirst({ where: (t, { eq }) => eq(t.prefix, k.slice(0, 16)) });
    expect(await K.revokeKey(B.board.id, row!.id)).toBeNull(); // only its own board can revoke it
    expect(await K.revokeKey(A.board.id, row!.id)).toMatch(/^Claude/);
    await expect(call("get_board")).rejects.toThrow();
    expect((await initialize(k)).status).toBe(401);
    await client.close().catch(() => {});
  });

  it("stops a key when the person who made it leaves the team", async () => {
    const robin = await user("Robin");
    await db.insert(schema.members).values({ boardId: A.board.id, userId: robin.id, role: "admin" });
    const k = (await K.createKey({ board: A.board, user: robin }, { name: `Robin's agent ${unique()}`, scope: "write" })).key;
    expect((await initialize(k)).status).toBe(200);
    await db.delete(schema.members).where(D.and(D.eq(schema.members.boardId, A.board.id), D.eq(schema.members.userId, robin.id)));
    expect((await initialize(k)).status).toBe(401);
  });

  it("holds a key to its per-minute write limit", async () => {
    const k = await key(A, "write");
    const { client, call } = await connect(k);
    await db
      .update(schema.apiKeys)
      .set({ windowStart: new Date(), windowWrites: K.LIMITS.writes })
      .where(D.eq(schema.apiKeys.prefix, k.slice(0, 16)));
    const r = await call("create_item", { title: "One too many" });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toMatch(/changes in the last minute/);
    expect(await db.query.items.findMany({ where: (t, { eq }) => eq(t.title, "One too many") })).toEqual([]);
    await client.close();
  });

  it("moves an item to done the way the admin does: shipped today, voters emailed, history under the key's name", async () => {
    // Two identical items, each with the same two confirmed voters (and one who never confirmed).
    const backlog = A.status("backlog").id;
    const [viaKey, viaAdmin] = await db
      .insert(schema.items)
      .values([
        { boardId: A.board.id, statusId: backlog, title: "Dark mode" },
        { boardId: A.board.id, statusId: backlog, title: "Dark mode" },
      ])
      .returning();
    const people = await db
      .insert(schema.visitors)
      .values([
        { boardId: A.board.id, email: `${unique()}@example.com`, name: "Ana", verifiedAt: new Date() },
        { boardId: A.board.id, email: `${unique()}@example.com`, name: "Ben", verifiedAt: new Date() },
        { boardId: A.board.id, email: `${unique()}@example.com`, name: "Cy" },
      ])
      .returning();
    await db.insert(schema.votes).values(
      [viaKey, viaAdmin].flatMap((it) => people.map((v, k) => ({ boardId: A.board.id, visitorId: v.id, itemId: it.id, confirmed: k < 2 }))),
    );

    const k = await key(A, "write", "Claude");
    const { client, data } = await connect(k);
    const moved = await data("move_item", { id: viaKey.id, status: "Shipped" });
    expect(moved.item).toMatchObject({ status: "Shipped", statusKind: "done", votes: 2 });
    expect(moved.emails).toMatchObject({ kind: "shipped", queued: 2 });
    await client.close();

    request.user = A.owner as TeamUser;
    request.cookie = A.board.id;
    const admin = await R.moveItem(A.board.id, { id: viaAdmin.id, statusId: A.status("done").id });
    expect(admin).toMatchObject({ ok: true, mail: "shipped", voters: 2, sent: true });

    const today = new Date().toISOString().slice(0, 10);
    const [a, b] = await Promise.all([viaKey, viaAdmin].map((it) => db.query.items.findFirst({ where: (t, { eq }) => eq(t.id, it.id) })));
    expect(a!.shippedOn).toBe(today);
    expect(b!.shippedOn).toBe(today);

    const mail = async (itemId: string) => {
      const [line] = await db.select().from(schema.activity).where(D.and(D.eq(schema.activity.itemId, itemId), D.eq(schema.activity.kind, "moved")));
      const rows = await db.select().from(schema.outbox).where(D.eq(schema.outbox.group, line.data.op as string));
      return {
        line,
        rows: rows
          .map((r) => ({ kind: r.kind, to: r.to, subject: r.subject, wait: Math.round((r.sendAfter.getTime() - r.createdAt.getTime()) / 1000), about: r.headers["x-ductmap-about"]?.trim().replace(itemId, "ITEM") }))
          .sort((x, y) => x.to.localeCompare(y.to)),
      };
    };
    const [k1, a1] = await Promise.all([mail(viaKey.id), mail(viaAdmin.id)]);
    expect(k1.rows).toHaveLength(2);
    expect(k1.rows).toEqual(a1.rows);
    expect(k1.rows.every((r) => r.kind === "shipped" && r.subject === "It’s live: Dark mode" && Math.abs(r.wait - 60) <= 1)).toBe(true);
    expect(k1.rows.map((r) => r.to)).toEqual(people.slice(0, 2).map((p) => p.email).sort());

    // The history says who: the key, by name, with no user. The admin's line is the teammate's.
    expect(k1.line).toMatchObject({ actorId: null, data: expect.objectContaining({ agent: expect.stringMatching(/^Claude/), toLabel: "Shipped", told: 2 }) });
    expect(k1.line.apiKeyId).not.toBeNull();
    expect(a1.line).toMatchObject({ actorId: A.owner.id, apiKeyId: null });
  });

  it("accepts, declines and replies through the admin's decisions, emails and validation included", async () => {
    const { client, call, data } = await connect(await key(A, "write"));
    // Same validation as the admin: a decline needs a reason.
    const empty = await call("decline_request", { id: A.req2.id, reason: "  " });
    expect(empty).toMatchObject({ isError: true, content: [{ text: expect.stringMatching(/Write a short reason/) }] });

    const accepted = await data("accept_request", { id: A.req.id, new_item: { status: "planned" }, reply: "Coming soon." });
    expect(accepted.request).toMatchObject({ status: "accepted", reply: { text: "Coming soon.", by: "Harbor" } });
    expect(accepted.item).toMatchObject({ title: "Harbor request", status: "Planned" });

    const declined = await data("decline_request", { id: A.req2.id, reason: "Not a fit right now." });
    expect(declined.request).toMatchObject({ status: "declined", statusLabel: "Not for now", declineReason: "Not a fit right now." });
    const again = await call("decline_request", { id: A.req2.id, reason: "Again" });
    expect(again.isError).toBe(true);

    const lines = await db.select().from(schema.activity).where(D.eq(schema.activity.requestId, A.req2.id));
    expect(lines.map((l) => l.kind)).toEqual(["request.declined"]);
    expect(lines[0].data.agent).toMatch(/^Claude/);

    const replied = await data("reply_to_request", { id: A.req.id, reply: "Thanks for asking." });
    expect(replied.request).toMatchObject({ status: "accepted", reply: { text: "Thanks for asking.", by: "Harbor" } });
    const row = await db.query.requests.findFirst({ where: (t, { eq }) => eq(t.id, A.req.id) });
    expect(row).toMatchObject({ title: "Harbor request", reply: "Thanks for asking.", replyById: null });
    await client.close();
  });

  it("drafts, edits and publishes a changelog post", async () => {
    const { client, data } = await connect(await key(A, "write"));
    const d = await data("draft_post", { title: "Dark mode is here", body: "It's here.\n\n- New: Dark mode", tags: ["new"] });
    expect(d.post).toMatchObject({ status: "draft", title: "Dark mode is here", tags: ["new"] });
    const u = await data("update_post", { id: d.post.id, title: "Dark mode is live" });
    expect(u.post).toMatchObject({ status: "draft", title: "Dark mode is live", body: "It's here.\n\n- New: Dark mode" });
    const p = await data("publish_post", { id: d.post.id });
    expect(p.post).toMatchObject({ status: "published" });
    expect(p.post.url).toContain(`#entry-${d.post.id}`);
    await client.close();
  });

  it("deletes a request through the admin's own delete: gone with its votes, the page expired at once, the history under the key's name", async () => {
    const [r] = await db.insert(schema.requests).values({ boardId: A.board.id, title: "test 1", status: "new" }).returning();
    const [v] = await db.insert(schema.visitors).values({ boardId: A.board.id, email: `${unique()}@example.com`, verifiedAt: new Date() }).returning();
    await db.insert(schema.votes).values({ boardId: A.board.id, visitorId: v.id, requestId: r.id, confirmed: true });
    revalidated.length = 0;

    const { client, call, data } = await connect(await key(A, "write", "Claude"));
    const deleted = await data("delete_request", { id: r.id });
    expect(deleted).toEqual({ deleted: true, request: { id: r.id, title: "test 1" }, votes: 1, mergedRequestsDeleted: 0 });
    expect(await db.query.requests.findFirst({ where: (t, { eq }) => eq(t.id, r.id) })).toBeUndefined();
    expect(await db.select().from(schema.votes).where(D.eq(schema.votes.requestId, r.id))).toEqual([]);
    expect(revalidated).toContain(`board:${A.board.id}`);

    const [line] = await db
      .select()
      .from(schema.activity)
      .where(D.and(D.eq(schema.activity.boardId, A.board.id), D.eq(schema.activity.kind, "request.deleted")));
    expect(line).toMatchObject({ actorId: null, requestId: null, data: expect.objectContaining({ id: r.id, votes: 1, agent: expect.stringMatching(/^Claude/) }) });
    expect(line.apiKeyId).not.toBeNull();

    const again = await call("delete_request", { id: r.id });
    expect(again).toMatchObject({ isError: true, content: [{ text: expect.stringMatching(/That request is gone/) }] });
    await client.close();
  });
  it("expires the page before the handler returns: Next drops revalidateTag calls made while the answer streams", async () => {
    const C = await board("Beacon", await user("Ana"));
    const token = await key(C, "write");
    revalidated.length = 0;
    const res = await send("http://localhost/api/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18", authorization: `Bearer ${token}` },
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "update_settings", arguments: { tagline: "Ships every week" } } }),
    });
    // Checked before the body is read: by then the route has returned and Next has applied what was queued.
    expect(revalidated).toContain(`board:${C.board.id}`);
    expect(await res.text()).toContain("Ships every week");
  });

  describe("board settings", () => {
    const boardRow = (id: string) => db.query.boards.findFirst({ where: (t, { eq }) => eq(t.id, id) }).then((b) => b!);
    const settingsLines = (boardId: string) =>
      db.select().from(schema.activity).where(D.and(D.eq(schema.activity.boardId, boardId), D.eq(schema.activity.kind, "settings.saved")));

    it("lists get_settings as a read and update_settings as a change that destroys nothing", async () => {
      const { client } = await connect(await key(A, "read"));
      const { tools } = await client.listTools();
      const get = tools.find((t) => t.name === "get_settings")!;
      const update = tools.find((t) => t.name === "update_settings")!;
      expect(get.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
      expect(update.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false, idempotentHint: true });
      expect(update.description).toMatch(/Ask the person you're helping before changing requests\.whoCanPost or turning a section off/);
      expect(update.description).toMatch(/Needs a read-and-write key made by the board’s owner or an admin\.$/);
      expect(update.description!.match(/Needs/g)).toHaveLength(1);
      await client.close();
    });

    it("reads the settings with a read-only key, in the documented shape, nothing secret", async () => {
      const C = await board("Pier", await user("Lee"));
      const { client, data } = await connect(await key(C, "read"));
      const { settings } = await data("get_settings");
      expect(Object.keys(settings).sort()).toEqual(
        ["badge", "badgeShows", "brandColor", "changelog", "display", "emailFooter", "name", "requests", "sections", "statuses", "tagline", "website"].sort(),
      );
      expect(settings).toMatchObject({
        name: "Pier",
        website: null,
        sections: { roadmap: true, requests: true, changelog: true },
        display: { showVotes: true, showBugs: true, showAreas: expect.any(Boolean), showFilterCounts: expect.any(Boolean) },
        requests: { whoCanPost: "verified", notifyTeam: true, duplicateMethod: "keywords" },
        changelog: { digest: "weekly", defaultArt: "shapes" },
        emailFooter: "minimal",
      });
      expect(settings.statuses.map((s: { kind: string }) => s.kind)).toEqual(["backlog", "planned", "progress", "done"]);
      expect(JSON.stringify(settings)).not.toMatch(/smtp|password|gemini|stripe|slug|domain/i);
      await client.close();
    });

    it("changes only the patched fields through the admin's save: history under the key, the page expired at once", async () => {
      const C = await board("Pier", await user("Lee"));
      const { client, data } = await connect(await key(C, "write", "Claude"));
      const before = (await data("get_settings")).settings;
      revalidated.length = 0;

      const r = await data("update_settings", { requests: { whoCanPost: "approve" }, statuses: [{ id: "done", label: "Released" }] });
      expect(r.changed).toEqual(["requests.whoCanPost", "statuses.done.label"]);
      expect(r.settings.requests).toEqual({ ...before.requests, whoCanPost: "approve" });
      expect({ ...r.settings, requests: before.requests, statuses: before.statuses }).toEqual(before);
      expect(r.settings.statuses.find((s: { kind: string }) => s.kind === "done").label).toBe("Released");
      expect((await data("get_settings")).settings).toEqual(r.settings);
      expect((await boardRow(C.board.id)).settings).toMatchObject({ requests: { whoCanPost: "approve" } });
      expect(revalidated).toEqual(expect.arrayContaining([`board:${C.board.id}`, "boards"]));

      const lines = await settingsLines(C.board.id);
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatchObject({ actorId: null, data: { changed: ["requests.whoCanPost", "statuses.done.label"], agent: expect.stringMatching(/^Claude/) } });
      expect(lines[0].apiKeyId).not.toBeNull();

      // The same patch again changes nothing and writes nothing.
      revalidated.length = 0;
      expect((await data("update_settings", { requests: { whoCanPost: "approve" } })).changed).toEqual([]);
      expect(await settingsLines(C.board.id)).toHaveLength(1);
      expect(revalidated).toEqual([]);
      await client.close();
    });

    it("refuses a key whose maker is now an editor, without using up its writes", async () => {
      const C = await board("Pier", await user("Lee"));
      const ed = await user("Eddie");
      await db.insert(schema.members).values({ boardId: C.board.id, userId: ed.id, role: "editor" });
      const k = (await K.createKey({ board: C.board, user: ed }, { name: `Eddie's agent ${unique()}`, scope: "write" })).key;
      const writes = async () => (await db.query.apiKeys.findFirst({ where: (t, { eq }) => eq(t.prefix, k.slice(0, 16)) }))!.windowWrites;
      const { client, call, data } = await connect(k);
      expect((await data("get_settings")).settings.name).toBe("Pier");
      const before = await writes();
      const r = await call("update_settings", { name: "Taken over" });
      expect(r).toMatchObject({ isError: true, content: [{ text: expect.stringMatching(/owner or an admin.*maker is now an editor/) }] });
      expect(await writes()).toBe(before);
      // Made an admin, the same key may.
      const role = (to: "admin" | "editor") =>
        db.update(schema.members).set({ role: to }).where(D.and(D.eq(schema.members.boardId, C.board.id), D.eq(schema.members.userId, ed.id)));
      await role("admin");
      const { client: again, data: data2 } = await connect(k);
      expect((await data2("update_settings", { tagline: "By an admin's key" })).changed).toEqual(["tagline"]);
      expect(await boardRow(C.board.id)).toMatchObject({ name: "Pier", tagline: "By an admin's key" });
      // Made an editor again, it may not.
      await role("editor");
      const { client: third, call: call3 } = await connect(k);
      expect((await call3("update_settings", { tagline: "Back to editor" })).isError).toBe(true);
      expect((await boardRow(C.board.id)).tagline).toBe("By an admin's key");
      await client.close();
      await again.close();
      await third.close();
    });

    it("answers bad values and fields it can't change with a sentence, and saves nothing", async () => {
      const C = await board("Pier", await user("Lee"));
      const { client, call } = await connect(await key(C, "write"));
      const refused = async (args: Record<string, unknown>, text: RegExp) => {
        const r = await call("update_settings", args);
        expect(r.isError, JSON.stringify(args)).toBe(true);
        expect(r.content[0].text).toMatch(text);
      };
      await refused({ name: "" }, /Add your product’s name/);
      await refused({ sections: { roadmap: false, requests: false, changelog: false } }, /Keep at least one part of your page on/);
      await refused({ brandColor: "blue" }, /^Pick a colour\. \(brandColor\)$/);
      await refused({ statuses: [{ id: "done", label: "x".repeat(25) }] }, /under 24 characters\. \(statuses\.done\.label\)$/);
      await refused({ requests: { whoCanPost: "anyone" } }, /requests\.whoCanPost: Invalid option: expected one of "verified"\|"approve"/);
      await refused({ statuses: [{ id: "shipping", label: "Out" }] }, /no status “shipping”/);
      await refused({ slug: "taken" }, /can’t change “slug”/);
      await refused({ customDomain: "roadmap.example.com" }, /can’t change “customDomain”/);
      await refused({ plan: "paid" }, /can’t change “plan”/);
      await refused({ members: [] }, /can’t change “members”/);
      await refused({ logoUrl: "/uploads/00000000-0000-0000-0000-000000000000.png" }, /can’t change “logoUrl”/);
      // Refused, not dropped: the allowed field beside it isn't saved either.
      await refused({ name: "Pier Two", slug: "pier-two" }, /can’t change “slug”/);
      await refused({ requests: { whoCanPost: "approve", moderators: ["x"] } }, /can’t change “requests\.moderators”/);
      await refused({ toString: "x" }, /^update_settings can’t change “toString”\. It changes only: name/);
      // "__proto__" never reaches the tool: the SDK's input parsing drops it, so it changes nothing (ops/settings.ts
      // refuses it by name when it does get there; see its tests).
      for (const args of [JSON.parse('{"__proto__": {"name": "Pier Two"}}'), { requests: JSON.parse('{"__proto__": {"whoCanPost": "approve"}}') }]) {
        const r = await call("update_settings", args);
        expect(r.isError).toBeFalsy();
        expect(JSON.parse(r.content[0].text)).toMatchObject({ changed: [], settings: { name: "Pier", requests: { whoCanPost: "verified" } } });
      }
      expect(await boardRow(C.board.id)).toMatchObject({ name: "Pier", slug: C.board.slug, plan: C.board.plan });
      expect(await settingsLines(C.board.id)).toEqual([]);
      await client.close();
    });

    it("keeps the badge on Free", async () => {
      const C = await board("Pier", await user("Lee"));
      await db.update(schema.boards).set({ plan: "free" }).where(D.eq(schema.boards.id, C.board.id));
      const { client, call } = await connect(await key(C, "write"));
      const r = await call("update_settings", { badge: false });
      expect(r).toMatchObject({ isError: true, content: [{ text: expect.stringMatching(/badge comes with Pro/) }] });
      await client.close();
    });

    it("never lets a key for board A change board B's settings", async () => {
      const C = await board("Pier", await user("Lee"));
      const E = await board("Quay", await user("Kim"));
      const before = await boardRow(E.board.id);
      const { client, data } = await connect(await key(C, "write"));
      const r = await data("update_settings", { name: "Pier Renamed", display: { showVotes: false } });
      expect(r.settings.name).toBe("Pier Renamed");
      expect((await boardRow(C.board.id)).name).toBe("Pier Renamed");
      expect(await boardRow(E.board.id)).toEqual(before);
      expect(await settingsLines(E.board.id)).toEqual([]);
      await client.close();
    });
  });
});
