/**
 * Database tests for pruneExpired: what goes and what stays. They run only when TEST_DATABASE_URL points at a
 * throwaway Postgres with the migrations applied (`npm run test:db` makes one), and are skipped otherwise.
 */
import { beforeAll, describe, expect, it } from "vitest";

const url = process.env.TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url;

describe.runIf(!!url)("pruneExpired (database)", () => {
  let db: typeof import("@/db")["db"];
  let schema: typeof import("@/db")["schema"];
  let pruneExpired: typeof import("./prune")["pruneExpired"];

  beforeAll(async () => {
    ({ db, schema } = await import("@/db"));
    ({ pruneExpired } = await import("./prune"));
  });

  const unique = () => `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  const HOUR = 3600_000;
  const DAY = 24 * HOUR;

  it("deletes expired links, codes and sessions, and keeps the ones still in use", async () => {
    const now = new Date();
    const ago = (ms: number) => new Date(now.getTime() - ms);
    const ahead = (ms: number) => new Date(now.getTime() + ms);

    // Sign-in links and codes (Better Auth): gone ten minutes after they expire.
    const tag = unique();
    const [vOld, vLive] = await db
      .insert(schema.verifications)
      .values([
        { identifier: `${tag}-old`, value: "x", expiresAt: ago(20 * 60_000) },
        { identifier: `${tag}-live`, value: "x", expiresAt: ahead(10 * 60_000) },
      ])
      .returning();

    // Sessions: gone a day after they expire.
    const [u] = await db.insert(schema.users).values({ name: "Maya", email: `${unique()}@example.com`, emailVerified: true }).returning();
    const [sLong, sRecent, sLive] = await db
      .insert(schema.sessions)
      .values([
        { userId: u.id, token: unique(), expiresAt: ago(DAY + HOUR) },
        { userId: u.id, token: unique(), expiresAt: ago(HOUR) },
        { userId: u.id, token: unique(), expiresAt: ahead(30 * DAY) },
      ])
      .returning();

    // Visitors' codes: gone once used or expired and a day old.
    const [b] = await db.insert(schema.boards).values({ slug: unique(), name: "Prune board" }).returning();
    const [v] = await db.insert(schema.visitors).values({ boardId: b.id, email: `${unique()}@example.com` }).returning();
    const code = (createdAt: Date, expiresAt: Date, usedAt: Date | null) => ({
      boardId: b.id,
      visitorId: v.id,
      codeHash: "h",
      linkHash: unique(),
      action: { kind: "subscribe" as const },
      createdAt,
      expiresAt,
      usedAt,
    });
    const [cUsedOld, cExpiredOld, cUsedRecent, cUnusedLive] = await db
      .insert(schema.visitorCodes)
      .values([
        code(ago(2 * DAY), ago(2 * DAY - HOUR), ago(2 * DAY)),
        code(ago(2 * DAY), ago(2 * DAY - HOUR), null),
        code(ago(HOUR), ahead(HOUR), ago(HOUR)),
        code(ago(2 * DAY), ahead(HOUR), null), // still valid: kept, however old
      ])
      .returning();

    // Custom domains people tried to add: kept a day, for the hourly limit.
    const [dOld, dRecent] = await db
      .insert(schema.domainChanges)
      .values([{ boardId: null, userId: unique(), createdAt: ago(2 * DAY) }, { boardId: null, userId: unique(), createdAt: ago(HOUR) }])
      .returning();

    // Invite sends: kept two days, for the daily limit.
    const [iOld, iRecent] = await db
      .insert(schema.inviteSends)
      .values([{ boardId: b.id, createdAt: ago(3 * DAY) }, { boardId: b.id, createdAt: ago(DAY + HOUR) }])
      .returning();

    const n = await pruneExpired(now);
    const sends = (await db.select({ id: schema.inviteSends.id }).from(schema.inviteSends)).map((r) => r.id);
    expect(sends).not.toContain(iOld.id);
    expect(sends).toContain(iRecent.id);
    const changes = (await db.select({ id: schema.domainChanges.id }).from(schema.domainChanges)).map((r) => r.id);
    expect(changes).not.toContain(dOld.id);
    expect(changes).toContain(dRecent.id);
    expect(n.verifications).toBeGreaterThanOrEqual(1);
    expect(n.sessions).toBeGreaterThanOrEqual(1);
    expect(n.codes).toBeGreaterThanOrEqual(2);

    const ids = async <T extends { id: string }>(rows: Promise<T[]>) => (await rows).map((r) => r.id);
    const verifications = await ids(db.select({ id: schema.verifications.id }).from(schema.verifications));
    expect(verifications).not.toContain(vOld.id);
    expect(verifications).toContain(vLive.id);

    const sessions = await ids(db.select({ id: schema.sessions.id }).from(schema.sessions));
    expect(sessions).not.toContain(sLong.id);
    expect(sessions).toContain(sRecent.id);
    expect(sessions).toContain(sLive.id);

    const codes = await ids(db.select({ id: schema.visitorCodes.id }).from(schema.visitorCodes));
    expect(codes).not.toContain(cUsedOld.id);
    expect(codes).not.toContain(cExpiredOld.id);
    expect(codes).toContain(cUsedRecent.id);
    expect(codes).toContain(cUnusedLive.id);

    // Visitors who never confirmed: gone a day later unless a code is still open. Confirmed ones stay.
    const [never, pending, confirmed] = await db
      .insert(schema.visitors)
      .values([
        { boardId: b.id, email: `${unique()}@example.com`, createdAt: ago(2 * DAY) },
        { boardId: b.id, email: `${unique()}@example.com`, createdAt: ago(2 * DAY) },
        { boardId: b.id, email: `${unique()}@example.com`, createdAt: ago(2 * DAY), verifiedAt: ago(2 * DAY) },
      ])
      .returning();
    await db.insert(schema.visitorCodes).values({ ...code(ago(HOUR), ahead(HOUR), null), visitorId: pending.id });
    const later = await pruneExpired(now);
    expect(later.visitors).toBeGreaterThanOrEqual(1);
    const visitors = await ids(db.select({ id: schema.visitors.id }).from(schema.visitors));
    expect(visitors).not.toContain(never.id);
    expect(visitors).toContain(pending.id);
    expect(visitors).toContain(confirmed.id);
    expect(visitors).toContain(v.id); // asked today: kept

    // Running it again finds nothing more of these.
    const again = await pruneExpired(now);
    expect(again.codes).toBe(0);
  });
});
