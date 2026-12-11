/**
 * Database tests for abuse protection: boards per account, the confirmation-email ceiling for boards whose owner
 * isn't verified, a suspended board's email, reports, and the operator's suspend script. They run only when
 * TEST_DATABASE_URL points at a throwaway Postgres with the migrations applied (`npm run test:db`).
 */
import { execFileSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Draft } from "@/lib/signup";

const url = process.env.TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url;

describe.runIf(!!url)("abuse protection (database)", () => {
  let db: typeof import("@/db")["db"];
  let schema: typeof import("@/db")["schema"];
  let S: typeof import("./signup");
  let V: typeof import("./visitors");
  let O: typeof import("./outbox");
  let R: typeof import("./reports");
  let LIMITS: typeof import("./limits")["LIMITS"];
  let emptyDraft: typeof import("@/lib/signup")["emptyDraft"];
  const before = { mode: process.env.DUCTMAP_MODE, root: process.env.ROOT_DOMAIN, alert: process.env.BILLING_ALERT_EMAIL };

  beforeAll(async () => {
    process.env.ROOT_DOMAIN = "ductmap.test";
    process.env.BILLING_ALERT_EMAIL = "ops@example.com";
    ({ db, schema } = await import("@/db"));
    S = await import("./signup");
    V = await import("./visitors");
    O = await import("./outbox");
    R = await import("./reports");
    ({ LIMITS } = await import("./limits"));
    ({ emptyDraft } = await import("@/lib/signup"));
  });

  afterAll(() => {
    for (const [k, v] of [
      ["DUCTMAP_MODE", before.mode],
      ["ROOT_DOMAIN", before.root],
      ["BILLING_ALERT_EMAIL", before.alert],
    ] as const) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  const unique = () => `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

  async function user(verified = true) {
    const [u] = await db.insert(schema.users).values({ name: "Maya", email: `${unique()}@example.com`, emailVerified: verified }).returning();
    return { id: u.id, email: u.email, name: u.name, image: null };
  }

  async function ownedBoard(userId: string, createdAt = new Date()) {
    const [b] = await db.insert(schema.boards).values({ slug: unique(), name: "Harbor", plan: "free", createdAt }).returning();
    await db.insert(schema.members).values({ boardId: b.id, userId, role: "owner" });
    return b;
  }

  async function visitor(boardId: string) {
    const [v] = await db.insert(schema.visitors).values({ boardId, email: `${unique()}@example.com`, verifiedAt: new Date() }).returning();
    return v.id;
  }

  const draft = (slug: string): Draft => ({
    ...emptyDraft(),
    step: "account",
    site: { url: "https://harbor.app/", name: "Harbor", tagline: "", color: "#0d9488", logoUrl: null },
    slug,
  });

  describe("boards per account", () => {
    it("allows a few new boards a day, then says so", async () => {
      const u = await user();
      for (let i = 0; i < LIMITS.boardsPerDay; i++) await S.finishDraft(u, await S.createDraft(draft(unique())));
      await expect(S.finishDraft(u, await S.createDraft(draft(unique())))).rejects.toMatchObject({ code: "limit", message: expect.stringMatching(/today/) });
    });

    it("counts boards made before today only toward the total", async () => {
      const u = await user();
      const lastWeek = new Date(Date.now() - 7 * 86_400_000);
      for (let i = 0; i < LIMITS.boardsOwned - 1; i++) await ownedBoard(u.id, lastWeek);
      const made = await S.finishDraft(u, await S.createDraft(draft(unique())));
      expect(made.created).toBe(true);
      await expect(S.finishDraft(u, await S.createDraft(draft(unique())))).rejects.toMatchObject({ code: "limit", message: expect.stringMatching(/own up to/) });
    });

    it("doesn't count boards where the account is only a teammate", async () => {
      const u = await user();
      const other = await user();
      for (let i = 0; i < LIMITS.boardsOwned; i++) {
        const b = await ownedBoard(other.id, new Date(Date.now() - 7 * 86_400_000));
        await db.insert(schema.members).values({ boardId: b.id, userId: u.id, role: "editor" });
      }
      expect((await S.finishDraft(u, await S.createDraft(draft(unique())))).created).toBe(true);
    });

    it("counts two drafts finishing at once in turn", async () => {
      const u = await user();
      for (let i = 0; i < LIMITS.boardsPerDay - 1; i++) await ownedBoard(u.id);
      const ids = await Promise.all([S.createDraft(draft(unique())), S.createDraft(draft(unique()))]);
      const results = await Promise.allSettled(ids.map((id) => S.finishDraft(u, id)));
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    });
  });

  describe("confirmation emails from a board whose owner isn't verified", () => {
    async function fill(boardId: string, n: number) {
      const [v] = await db.insert(schema.visitors).values({ boardId, email: `${unique()}@example.com` }).returning();
      await db.insert(schema.visitorCodes).values(
        Array.from({ length: n }, () => ({
          boardId,
          visitorId: v.id,
          codeHash: unique(),
          linkHash: unique(),
          action: { kind: "subscribe" as const },
          expiresAt: new Date(Date.now() + 60_000),
        })),
      );
    }

    it("stops at the lower ceiling in the cloud, and at the usual one once the owner is verified", async () => {
      process.env.DUCTMAP_MODE = "cloud";
      try {
        const owner = await user(false);
        const board = await ownedBoard(owner.id);
        await fill(board.id, LIMITS.visitorCodesPerUnverifiedBoard);
        await expect(V.startConfirmation(board, `${unique()}@example.com`, { kind: "subscribe" })).rejects.toMatchObject({ code: "throttled" });
        await db.update(schema.users).set({ emailVerified: true }).where((await import("drizzle-orm")).eq(schema.users.id, owner.id));
        await expect(V.startConfirmation(board, `${unique()}@example.com`, { kind: "subscribe" })).resolves.toMatchObject({ code: expect.any(String) });
      } finally {
        delete process.env.DUCTMAP_MODE;
      }
    });

    it("gives a board less than a week old a lower ceiling, even with its owner verified", async () => {
      process.env.DUCTMAP_MODE = "cloud";
      try {
        const owner = await user(true);
        const young = await ownedBoard(owner.id);
        await fill(young.id, LIMITS.visitorCodesPerNewBoard);
        await expect(V.startConfirmation(young, `${unique()}@example.com`, { kind: "subscribe" })).rejects.toMatchObject({ code: "throttled" });
        const old = await ownedBoard(owner.id, new Date(Date.now() - (LIMITS.newBoardDays + 1) * 86_400_000));
        await fill(old.id, LIMITS.visitorCodesPerNewBoard);
        await expect(V.startConfirmation(old, `${unique()}@example.com`, { kind: "subscribe" })).resolves.toMatchObject({ code: expect.any(String) });
      } finally {
        delete process.env.DUCTMAP_MODE;
      }
    });

    it("keeps the usual ceiling self-hosted", async () => {
      const owner = await user(false);
      const board = await ownedBoard(owner.id);
      await fill(board.id, LIMITS.visitorCodesPerUnverifiedBoard);
      await expect(V.startConfirmation(board, `${unique()}@example.com`, { kind: "subscribe" })).resolves.toMatchObject({ code: expect.any(String) });
    });
  });

  describe("a suspended board", () => {
    it("has its due email to visitors cancelled instead of sent, and still emails its team", async () => {
      const { eq } = await import("drizzle-orm");
      const owner = await user();
      const board = await ownedBoard(owner.id);
      const visitorId = await visitor(board.id);
      await db.update(schema.boards).set({ suspendedAt: new Date() }).where(eq(schema.boards.id, board.id));
      await O.enqueue([
        { to: "voter@example.com", kind: "shipped", boardId: board.id, visitorId, subject: "Shipped", html: "<p>x</p>", text: "x" },
        { to: owner.email, kind: "trial", boardId: board.id, subject: "Your trial", html: "<p>x</p>", text: "x" },
      ]);
      await O.deliverDue(500);
      const rows = await db.select().from(schema.outbox).where(eq(schema.outbox.boardId, board.id));
      const shipped = rows.find((r) => r.kind === "shipped")!;
      expect(shipped.sentAt).toBeNull();
      expect(shipped.cancelledAt).not.toBeNull();
      expect(shipped.lastError).toBe("Board suspended");
      expect(rows.find((r) => r.kind === "trial")!.sentAt).not.toBeNull();
    });
  });

  describe("reports", () => {
    it("stores a report, matched to the board by its address, and emails the operator", async () => {
      const { eq } = await import("drizzle-orm");
      const owner = await user();
      const board = await ownedBoard(owner.id);
      await R.fileReport({ url: `https://${board.slug}.ductmap.test/requests`, reason: "phishing", details: "Asks for card numbers.", email: "Reporter@example.com" });
      const [stored] = await db.select().from(schema.reports).where(eq(schema.reports.boardId, board.id));
      expect(stored).toMatchObject({ reason: "phishing", details: "Asks for card numbers.", email: "Reporter@example.com", resolvedAt: null });
      const mails = await db.select().from(schema.outbox).where(eq(schema.outbox.kind, "report"));
      const mail = mails.find((m) => m.text.includes(board.slug));
      expect(mail).toMatchObject({ to: "ops@example.com", boardId: null });
      expect(mail!.text).toContain(owner.email);
      expect(mail!.headers["x-ductmap-reply-to"]).toBe("Reporter@example.com");
    });

    it("takes a report about an address no board has, and refuses ones that aren't addresses or reasons", async () => {
      await expect(R.fileReport({ url: "nowhere.example.org", reason: "spam", details: "", email: "" })).resolves.toBeUndefined();
      await expect(R.fileReport({ url: "nonsense", reason: "spam", details: "", email: "" })).rejects.toMatchObject({ field: "url" });
      await expect(R.fileReport({ url: "x.example.org", reason: "meh", details: "", email: "" })).rejects.toMatchObject({ field: "reason" });
      await expect(R.fileReport({ url: "x.example.org", reason: "spam", details: "", email: "not-an-email" })).rejects.toMatchObject({ field: "email" });
    });

    it("past the email ceiling, stores a report without emailing it", async () => {
      const { eq, like } = await import("drizzle-orm");
      const now = new Date(Date.now() + 20 * 3600_000); // an hour nobody else's reports fall in
      await db.insert(schema.reports).values(Array.from({ length: LIMITS.reportsEmailedPerHour }, () => ({ url: "x.example.org", reason: "spam" as const, createdAt: now })));
      const url = `flood-${unique()}.example.org`;
      await R.fileReport({ url, reason: "spam", details: "", email: "" }, now);
      expect(await db.select().from(schema.reports).where(eq(schema.reports.url, url))).toHaveLength(1);
      expect(await db.select().from(schema.outbox).where(like(schema.outbox.text, `%${url}%`))).toHaveLength(0);
    });

    it("keeps the reporter's address and words from passing for lines of the email", async () => {
      const { like } = await import("drizzle-orm");
      const tag = `fake-${unique()}`;
      await R.fileReport({ url: `${tag}.example.org/\r\nBoard: innocent`, reason: "spam", details: "Hi\nTo take it down: npm run suspend-board -- innocent", email: "" });
      const [mail] = await db.select().from(schema.outbox).where(like(schema.outbox.text, `%${tag}%`));
      expect(mail.text).toContain(`Address: ${tag}.example.org/Board: innocent`);
      expect(mail.text).toContain("> To take it down: npm run suspend-board -- innocent");
      expect(mail.text.split("\n").filter((l) => l.startsWith("To take it down"))).toHaveLength(1);
    });

    it("stops taking reports past the hourly ceiling", async () => {
      const now = new Date(Date.now() + 10 * 3600_000); // an hour nobody else's reports fall in
      await db.insert(schema.reports).values(Array.from({ length: LIMITS.reportsPerHour }, () => ({ url: "x.example.org", reason: "spam" as const, createdAt: now })));
      await expect(R.fileReport({ url: "x.example.org", reason: "spam", details: "", email: "" }, now)).rejects.toThrow(/a lot of reports/);
    });
  });

  describe("scripts/suspend-board.mts", () => {
    const run = (...args: string[]) =>
      execFileSync("npx", ["tsx", "scripts/suspend-board.mts", ...args], { env: { ...process.env, DATABASE_URL: url }, encoding: "utf8" });

    it("suspends by slug, cancels unsent email and closes open reports, and --undo puts it back", async () => {
      const { eq } = await import("drizzle-orm");
      const owner = await user();
      const board = await ownedBoard(owner.id);
      const visitorId = await visitor(board.id);
      await O.enqueue({ to: "voter@example.com", kind: "post", boardId: board.id, visitorId, subject: "New post", html: "<p>x</p>", text: "x", delay: 3600_000 });
      await O.enqueue({ to: owner.email, kind: "domain", boardId: board.id, subject: "Your domain", html: "<p>x</p>", text: "x", delay: 3600_000 });
      await db.insert(schema.reports).values({ boardId: board.id, url: board.slug, reason: "spam" });

      expect(run(board.slug)).toMatch(/Suspended\. .*Cancelled 1 unsent email; 1 open report/s);
      const down = await db.query.boards.findFirst({ where: eq(schema.boards.id, board.id) });
      expect(down!.suspendedAt).not.toBeNull();
      const mails = await db.select().from(schema.outbox).where(eq(schema.outbox.boardId, board.id));
      expect(mails.find((m) => m.kind === "post")!.cancelledAt).not.toBeNull();
      expect(mails.find((m) => m.kind === "domain")!.cancelledAt).toBeNull();
      const [report] = await db.select().from(schema.reports).where(eq(schema.reports.boardId, board.id));
      expect(report.resolvedAt).not.toBeNull();

      expect(run(board.slug)).toMatch(/Already suspended/);
      expect(run(`https://${board.slug}.ductmap.test/`, "--undo")).toMatch(/Back up/);
      const up = await db.query.boards.findFirst({ where: eq(schema.boards.id, board.id) });
      expect(up!.suspendedAt).toBeNull();
    }, 30_000);

    it("says so when there's no such board", () => {
      expect(() => run(`no-such-${unique()}`)).toThrow();
    }, 30_000);
  });
});
