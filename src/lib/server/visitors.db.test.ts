/**
 * Database tests for the visitor flow and the outbox: the parts where races matter. They run only when
 * TEST_DATABASE_URL points at a throwaway Postgres with the migrations applied (`npm run test:db` makes one), and are
 * skipped otherwise (CI has no database).
 */
import { beforeAll, describe, expect, it } from "vitest";

const url = process.env.TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url;

describe.runIf(!!url)("visitors and outbox (database)", () => {
  // Imported after DATABASE_URL is set, so the pool connects to the test database.
  let db: typeof import("@/db")["db"];
  let schema: typeof import("@/db")["schema"];
  let V: typeof import("./visitors");
  let O: typeof import("./outbox");
  let board: Awaited<ReturnType<typeof makeBoard>>;
  let itemId: string;

  async function makeBoard() {
    const { DEFAULT_STATUSES } = await import("@/db/defaults");
    const [b] = await db.insert(schema.boards).values({ slug: `t-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name: "Test board" }).returning();
    const statuses = await db.insert(schema.statuses).values(DEFAULT_STATUSES.map((s, position) => ({ boardId: b.id, position, ...s }))).returning();
    const [item] = await db.insert(schema.items).values({ boardId: b.id, statusId: statuses[0].id, title: "Dark mode" }).returning();
    itemId = item.id;
    return b;
  }

  beforeAll(async () => {
    ({ db, schema } = await import("@/db"));
    V = await import("./visitors");
    O = await import("./outbox");
    board = await makeBoard();
  });

  const vote = () => ({ kind: "vote" as const, target: "item" as const, id: itemId });
  const wrong = (code: string) => (code === "000000" ? "111111" : "000000");

  it("sends one code per address even when asked 30 times at once", async () => {
    const results = await Promise.allSettled(Array.from({ length: 30 }, () => V.startConfirmation(board, "burst@example.com", vote())));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });

  it("evaluates at most five guesses for a code, however many arrive at once", async () => {
    const { code, visitor } = await V.startConfirmation(board, "guess@example.com", vote());
    const guesses = Array.from({ length: 200 }, (_, i) => (i === 199 ? code : wrong(code)));
    const results = await Promise.allSettled(guesses.map((g) => V.confirmCode(board, "guess@example.com", g)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(0);
    const row = await db.query.visitorCodes.findFirst({ where: (c, { eq }) => eq(c.visitorId, visitor.id) });
    expect(row!.attempts).toBe(5);
    await expect(V.confirmCode(board, "guess@example.com", code)).rejects.toThrow(/Too many tries/);
  });

  it("runs the action once when the right code arrives twice at once", async () => {
    const { code } = await V.startConfirmation(board, "twice@example.com", { kind: "post", type: "feature", title: "Export to CSV", details: "" });
    const results = await Promise.allSettled([V.confirmCode(board, "twice@example.com", code), V.confirmCode(board, "twice@example.com", code)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const posts = await db.query.requests.findMany({ where: (r, { and, eq }) => and(eq(r.boardId, board.id), eq(r.title, "Export to CSV")) });
    expect(posts).toHaveLength(1);
  });

  it("uses a link once", async () => {
    const { link } = await V.startConfirmation(board, "link@example.com", vote());
    const results = await Promise.allSettled([V.confirmLink(board, link), V.confirmLink(board, link)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });

  it("never sends a cancelled email, and sends a due one once with two workers", async () => {
    const mail = { kind: "post", subject: "s", html: "<p>h</p>", text: "t", boardId: board.id };
    await O.enqueue([{ ...mail, to: "keep@example.com", group: "g-keep" }, { ...mail, to: "undo@example.com", group: "g-undo" }]);
    expect(await O.cancelGroup("00000000-0000-0000-0000-000000000000", "g-undo")).toBe(0); // another board's key stops nothing
    expect(await O.cancelGroup(board.id, "g-undo")).toBe(1);
    const sent = await Promise.all([O.deliverDue(), O.deliverDue()]);
    const rows = await db.query.outbox.findMany({ where: (o, { inArray }) => inArray(o.group, ["g-keep", "g-undo"]) });
    expect(rows.find((r) => r.to === "keep@example.com")?.sentAt).toBeTruthy();
    expect(rows.find((r) => r.to === "undo@example.com")?.sentAt).toBeNull();
    expect(sent.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(1);
    expect(rows.filter((r) => r.sentAt)).toHaveLength(1);
  });

  it("holds the hourly posting limit when 40 posts arrive at once", async () => {
    const { code } = await V.startConfirmation(board, "poster@example.com", { kind: "subscribe" });
    const { visitorId } = await V.confirmCode(board, "poster@example.com", code);
    const results = await Promise.allSettled(
      Array.from({ length: 40 }, (_, i) => V.postRequest(board, visitorId, { type: "feature", title: `Idea ${i}`, details: "" })),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(10);
  });

  it("keeps the name given with a post, and only replaces it with another", async () => {
    const { code } = await V.startConfirmation(board, "named@example.com", { kind: "subscribe" });
    const { visitorId } = await V.confirmCode(board, "named@example.com", code);
    const name = async () => (await db.query.visitors.findFirst({ where: (v, { eq }) => eq(v.id, visitorId) }))?.name;
    await V.postRequest(board, visitorId, { type: "feature", title: "Named idea", details: "", name: "  Maksym Zinko " });
    expect(await name()).toBe("Maksym Zinko");
    await V.postRequest(board, visitorId, { type: "feature", title: "Second idea", details: "" });
    expect(await name()).toBe("Maksym Zinko");
    await V.postRequest(board, visitorId, { type: "feature", title: "Third idea", details: "", name: "Max Zinko" });
    expect(await name()).toBe("Max Zinko");
    await V.setVisitorName(visitorId, null);
    expect(await name()).toBeNull();
  });

  it("carries the name through the emailed code", async () => {
    const action = { kind: "post" as const, type: "feature" as const, title: "Coded idea", details: "", name: "Ana Bea" };
    const { code } = await V.startConfirmation(board, "coded@example.com", action);
    const { visitorId } = await V.confirmCode(board, "coded@example.com", code);
    expect((await db.query.visitors.findFirst({ where: (v, { eq }) => eq(v.id, visitorId) }))?.name).toBe("Ana Bea");
  });

  it("stops queued mail when a visitor unsubscribes", async () => {
    const { code } = await V.startConfirmation(board, "leaver@example.com", { kind: "subscribe" });
    const { visitorId } = await V.confirmCode(board, "leaver@example.com", code);
    await O.enqueue({ kind: "post", to: "leaver@example.com", visitorId, subject: "s", html: "h", text: "t", boardId: board.id, delay: 3600_000 });
    await V.unsubscribeAll(board, visitorId);
    const row = await db.query.outbox.findFirst({ where: (o, { eq }) => eq(o.visitorId, visitorId) });
    expect(row?.cancelledAt).toBeTruthy();
  });

  it("doesn't spend a code on an idea that was archived meanwhile", async () => {
    const { statusId } = (await db.query.items.findFirst({ where: (i, { eq }) => eq(i.id, itemId) }))!;
    const [gone] = await db.insert(schema.items).values({ boardId: board.id, statusId, title: "Soon archived" }).returning();
    const { code, visitor } = await V.startConfirmation(board, "late@example.com", { kind: "vote", target: "item", id: gone.id });
    const { eq } = await import("drizzle-orm");
    await db.update(schema.items).set({ archivedAt: new Date() }).where(eq(schema.items.id, gone.id));
    await expect(V.confirmCode(board, "late@example.com", code)).rejects.toThrow(/isn’t open for votes/);
    const row = await db.query.visitorCodes.findFirst({ where: (c, { eq }) => eq(c.visitorId, visitor.id) });
    expect(row?.usedAt).toBeNull();
  });

  it("answers the same for an unknown address as for a code that ran out", async () => {
    await expect(V.confirmCode(board, "never-here@example.com", "123456")).rejects.toThrow("That code ran out. We can send a new one.");
  });

  it("prunes old cancelled email and empties old sent email, keeping the row", async () => {
    const { eq } = await import("drizzle-orm");
    const old = new Date(Date.now() - (O.KEEP_DAYS + 1) * 86_400_000);
    const mail = { kind: "post", subject: "s", html: "<p>h</p>", text: "t", boardId: board.id };
    await O.enqueue([{ ...mail, to: "old-cancel@example.com", group: "g-prune-c" }, { ...mail, to: "old-sent@example.com", group: "g-prune-s" }]);
    await db.update(schema.outbox).set({ cancelledAt: old }).where(eq(schema.outbox.group, "g-prune-c"));
    await db.update(schema.outbox).set({ sentAt: old }).where(eq(schema.outbox.group, "g-prune-s"));
    await O.pruneOutbox();
    expect(await db.query.outbox.findFirst({ where: (o, { eq }) => eq(o.group, "g-prune-c") })).toBeUndefined();
    const sent = await db.query.outbox.findFirst({ where: (o, { eq }) => eq(o.group, "g-prune-s") });
    expect(sent).toMatchObject({ html: "", text: "", subject: "s" });
  });
});
