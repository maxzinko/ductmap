/**
 * Database tests for custom domains (./domains.ts): proving a domain with the board's TXT record, walking it to live
 * with Vercel, what's served on which host, other boards claiming the same host, breaking and coming back, removing,
 * expiry, the board losing Pro or being deleted, and Vercel's refusals. Vercel, DNS and the HTTPS check are a fake
 * (./vercel-fake.ts). They run only when TEST_DATABASE_URL points at a throwaway Postgres with the migrations applied
 * (`npm run test:db`).
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { FakeVercel, vercelError } from "./vercel-fake";

vi.mock("next/cache", () => ({ updateTag: () => {}, revalidateTag: () => {}, cacheLife: () => {}, cacheTag: () => {} }));
let requestHost = "localhost";
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: requestHost }), cookies: async () => ({ get: () => undefined }) }));

const url = process.env.TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url;

describe.runIf(!!url)("custom domains (database)", () => {
  let db: (typeof import("@/db"))["db"];
  let schema: (typeof import("@/db"))["schema"];
  let D: typeof import("./domains");
  let V: typeof import("./vercel");
  let findBoard: (typeof import("@/lib/board"))["findBoard"];
  let publicUrl: (typeof import("./admin"))["publicUrl"];
  let boardOrigin: (typeof import("./notify"))["boardOrigin"];
  let crawlTarget: (typeof import("./crawl"))["crawlTarget"];
  let proxy: (typeof import("@/proxy"))["proxy"];
  const saved = { ...process.env };
  let fake = new FakeVercel();

  beforeAll(async () => {
    Object.assign(process.env, {
      DUCTMAP_MODE: "cloud",
      APP_URL: "https://ductmap.com",
      ROOT_DOMAIN: "ductmap.app",
      VERCEL_API_TOKEN: "fake",
      VERCEL_PROJECT_ID: "prj_test",
      BILLING_ALERT_EMAIL: "ops@example.com",
    });
    delete process.env.STRIPE_SECRET_KEY;
    ({ db, schema } = await import("@/db"));
    D = await import("./domains");
    V = await import("./vercel");
    ({ findBoard } = await import("@/lib/board"));
    ({ publicUrl } = await import("./admin"));
    ({ boardOrigin } = await import("./notify"));
    ({ crawlTarget } = await import("./crawl"));
    ({ proxy } = await import("@/proxy"));
  });
  beforeEach(() => {
    fake = new FakeVercel();
    V.setVercelForTests(fake);
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
  });
  // Only this file writes these tables; the jobs look across every row, so each test starts with none.
  afterEach(async () => {
    await db.delete(schema.boardDomains);
    await db.delete(schema.domainChanges);
    delete process.env.DOMAIN_DENYLIST;
  });
  afterAll(() => {
    V.setVercelForTests(null);
    process.env = saved;
  });

  const unique = () => `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  let clock = 0;
  /** A moment `min` minutes ahead, always a little later than the last one (checks are at most every 10 seconds). */
  const later = (min: number) => new Date(Date.now() + min * 60_000 + (clock += 11_000));
  const DAY = 86_400_000;

  /** A cloud board with an owner. */
  async function makeBoard(plan: "free" | "paid" = "paid") {
    const [board] = await db.insert(schema.boards).values({ slug: unique(), name: "Harbor", plan }).returning();
    const [u] = await db.insert(schema.users).values({ name: "Maya", email: `${unique()}@example.com`, emailVerified: true }).returning();
    await db.insert(schema.members).values({ boardId: board.id, userId: u.id, role: "owner" });
    return { board, email: u.email };
  }
  type B = Awaited<ReturnType<typeof makeBoard>>["board"];
  const reload = async (id: string) => (await db.query.boards.findFirst({ where: eq(schema.boards.id, id) }))!;
  const rowOf = (boardId: string) => db.query.boardDomains.findFirst({ where: eq(schema.boardDomains.boardId, boardId) });
  const rowsFor = (host: string) => db.query.boardDomains.findMany({ where: eq(schema.boardDomains.host, host) });
  const mails = (boardId: string) => db.query.outbox.findMany({ where: and(eq(schema.outbox.boardId, boardId), eq(schema.outbox.kind, "domain")) });
  const hostOf = () => `roadmap.${unique()}.com`;
  /** Puts the board's token in the host's TXT record, as its owner would. */
  const prove = async (board: B, host: string) => fake.prove(host, (await rowOf(board.id))!.token);

  /** Adds `host`, with DNS, its TXT record and HTTPS all in place, and brings it to live. */
  async function live(board: B, host = hostOf()) {
    fake.setDns(host, true);
    fake.setCert(host);
    await D.addDomain(board, host);
    await prove(board, host);
    const v = await D.checkDomainNow(board, later(0));
    expect(v.custom?.status).toBe("live");
    return host;
  }

  it("waits for the board's TXT record before adding anything to Vercel, then walks the domain to live", async () => {
    const { board, email } = await makeBoard();
    const host = hostOf();
    const v = await D.addDomain(board, ` https://${host.toUpperCase()}/requests `);
    const token = (await rowOf(board.id))!.token;
    expect(token).toMatch(/^[0-9a-f]{24}$/);
    expect(v.custom).toMatchObject({ host, status: "pending", zone: host.slice("roadmap.".length) });
    expect(v.custom!.records).toEqual([
      { type: "CNAME", name: "roadmap", value: "cname.vercel-dns.com" },
      { type: "TXT", name: "_ductmap-challenge.roadmap", value: `ductmap-verify=${token}` },
    ]);
    // DNS pointed and HTTPS answering are not enough: without the token nothing goes to Vercel and nothing is served.
    fake.setDns(host, true);
    fake.setCert(host);
    expect((await D.checkDomainNow(board, later(1))).custom).toMatchObject({ status: "pending", reason: expect.stringMatching(/TXT record/) });
    expect(fake.project.has(host)).toBe(false);
    expect(fake.calls.some((c) => c.startsWith("add"))).toBe(false);
    expect(await findBoard(host)).toBeNull();

    fake.setCert(host, false);
    fake.prove(host, token);
    expect((await D.checkDomainNow(board, later(2))).custom?.status).toBe("issuing");
    expect(fake.project.has(host)).toBe(true);
    expect(await findBoard(host)).toBeNull();
    expect((await reload(board.id)).customDomain).toBeNull();

    fake.setCert(host);
    // At most one check every 10 seconds: one right after is skipped.
    const t = later(3);
    expect((await D.checkDomainNow(board, t)).custom?.status).toBe("live");
    expect((await D.checkDomainNow(board, new Date(t.getTime() + 5_000))).custom?.status).toBe("live");
    const b = await reload(board.id);
    expect(b.customDomain).toBe(host);
    expect((await findBoard(host))?.id).toBe(board.id);
    expect(publicUrl(b)).toBe(`https://${host}`);
    expect(boardOrigin(b)).toBe(`https://${host}`);
    expect((await mails(board.id)).map((m) => [m.to, m.subject])).toEqual([[email, `${host} is live`]]);
    // The record the owner set from the start keeps being the one shown, though Vercel now ranks another first.
    expect((await rowOf(board.id))!.records[0]).toEqual({ type: "CNAME", name: "roadmap", value: "cname.vercel-dns.com" });
  });

  it("keeps showing the record it showed first when the TXT record comes before the CNAME", async () => {
    const { board } = await makeBoard();
    const host = hostOf();
    await D.addDomain(board, host);
    await prove(board, host);
    expect((await D.checkDomainNow(board, later(1))).custom?.records[0]).toEqual({ type: "CNAME", name: "roadmap", value: "cname.vercel-dns.com" });
    expect(fake.project.has(host)).toBe(true);
    fake.setDns(host, true);
    fake.setCert(host);
    const v = await D.checkDomainNow(board, later(2));
    expect(v.custom).toMatchObject({ status: "live" });
    expect(v.custom?.records[0]).toEqual({ type: "CNAME", name: "roadmap", value: "cname.vercel-dns.com" });
  });

  it("concludes nothing when Vercel's DNS check doesn't know a domain that's on the project", async () => {
    const { board } = await makeBoard();
    const host = await live(board);
    vi.spyOn(fake, "config").mockResolvedValue(null);
    try {
      for (const m of [7 * 60, 7 * 60 + 11, 7 * 60 + 22]) await D.checkRow((await rowOf(board.id))!, later(m));
    } finally {
      vi.mocked(fake.config).mockRestore();
    }
    expect(await rowOf(board.id)).toMatchObject({ status: "live", failures: 0 });
    expect((await mails(board.id)).map((m) => m.subject)).toEqual([`${host} is live`]);
  });

  it("shows an A record and the TXT record for a root domain", async () => {
    const { board } = await makeBoard();
    const apex = `${unique()}.com`;
    const v = await D.addDomain(board, apex);
    expect(v.custom?.records).toEqual([
      { type: "A", name: "@", value: "76.76.21.21" },
      { type: "TXT", name: "_ductmap-challenge", value: expect.stringMatching(/^ductmap-verify=/) },
    ]);
    expect(v.custom?.zone).toBe(apex);
  });

  it("waits for Vercel's TXT record too when the domain is used on another Vercel account", async () => {
    const { board } = await makeBoard();
    const host = hostOf();
    fake.elsewhere.add(host);
    fake.setDns(host, true);
    fake.setCert(host);
    await D.addDomain(board, host);
    await prove(board, host);
    const v = await D.checkDomainNow(board, later(1));
    expect(v.custom?.status).toBe("verifying");
    expect(v.custom?.records).toContainEqual(expect.objectContaining({ type: "TXT", name: "_vercel" }));
    expect(v.custom?.reason).toMatch(/Vercel’s TXT record/);
    expect(await findBoard(host)).toBeNull();
    fake.setVercelTxt(host);
    expect((await D.checkDomainNow(board, later(2))).custom?.status).toBe("live");
  });

  it("refuses bad, own, denied and taken domains, and a second one on a board", async () => {
    const { board } = await makeBoard();
    await expect(D.addDomain(board, "10.0.0.1")).rejects.toThrow(/IP address/);
    await expect(D.addDomain(board, `${board.slug}.ductmap.app`)).rejects.toThrow(/Ductmap’s own/);
    await expect(D.addDomain(board, "www.ductmap.com")).rejects.toThrow(/Ductmap’s own/);
    process.env.DOMAIN_DENYLIST = "acme.io, other.dev";
    await expect(D.addDomain(board, "roadmap.acme.io")).rejects.toThrow(/can’t be connected here/);
    const host = await live(board);
    await expect(D.addDomain(board, hostOf())).rejects.toThrow(/Remove .* first/);
    const other = (await makeBoard()).board;
    await expect(D.addDomain(other, host.toUpperCase())).rejects.toThrow(/already connected/);
    expect(fake.calls.filter((c) => c.startsWith("add"))).toHaveLength(1);
    // Another subdomain of the same domain is another board's to prove, and goes to Vercel like any other.
    const sibling = host.replace(/^roadmap\./, "status.");
    await live(other, sibling);
    expect(fake.project.has(sibling)).toBe(true);
  });

  it("only lets a Pro board add one, billing on or off", async () => {
    const { board } = await makeBoard("free");
    await expect(D.addDomain(board, hostOf())).rejects.toThrow(/come with Pro/);
    expect((await D.domainView(board)).allowed).toBe(false);
  });

  it("limits tries at adding to 10 an hour per board, refused ones included, before anything is looked at", async () => {
    const { board } = await makeBoard();
    for (let i = 0; i < 5; i++) {
      await D.addDomain(board, hostOf());
      await D.removeDomain(board);
    }
    for (let i = 0; i < 5; i++) await expect(D.addDomain(board, "not a domain")).rejects.toThrow(/doesn’t look like a domain/);
    const calls = fake.calls.length;
    await expect(D.addDomain(board, hostOf())).rejects.toThrow(/a lot of domains/);
    expect(fake.calls.length).toBe(calls);
  });

  it("stops a board from pre-claiming someone else's domain: the owner who proves it takes it", async () => {
    const { board: squatter } = await makeBoard();
    const host = hostOf();
    // The victim's DNS already points at Vercel (for a board they're about to set up), with HTTPS answering.
    fake.setDns(host, true);
    fake.setCert(host);
    await D.addDomain(squatter, host);
    await D.domainJobs(later(5));
    expect((await rowOf(squatter.id))?.status).toBe("pending");
    expect(fake.project.has(host)).toBe(false);
    expect(await findBoard(host)).toBeNull();

    // The real owner adds it too (allowed while the other is unproven), puts its token in DNS, and wins.
    const { board: owner } = await makeBoard();
    await D.addDomain(owner, host);
    await prove(owner, host);
    expect((await D.checkDomainNow(owner, later(6))).custom?.status).toBe("live");
    expect((await findBoard(host))?.id).toBe(owner.id);
    expect(await rowOf(squatter.id)).toBeUndefined();
    expect((await D.domainView(squatter)).custom).toBeNull();
    expect((await mails(squatter.id)).map((m) => m.subject)).toEqual([`${host} was connected to another board`]);
    // The squatter's row was never on Vercel: letting it go doesn't take the owner's domain off.
    await D.domainJobs(later(7));
    expect(await rowsFor(host)).toHaveLength(1);
    expect(fake.calls.filter((c) => c.startsWith("remove"))).toEqual([]);
    expect(fake.project.has(host)).toBe(true);
  });

  it("doesn't let another board take over a dangling CNAME left after a disconnect", async () => {
    const { board } = await makeBoard();
    const host = await live(board);
    await D.removeDomain(board);
    // The old owner leaves DNS as it was: the CNAME to Vercel and their TXT record.
    const { board: taker } = await makeBoard();
    await D.addDomain(taker, host);
    for (let i = 1; i <= 3; i++) await D.checkDomainNow(taker, later(i * 10));
    expect((await rowOf(taker.id))?.status).toBe("pending");
    expect(fake.project.has(host)).toBe(false);
    expect(await findBoard(host)).toBeNull();
    expect(rewrite(await get(`https://${host}/`))).toContain("/_ductmap/no-board");
  });

  it("lets an unproven domain go after 7 days, and tells the owner", async () => {
    const { board, email } = await makeBoard();
    const host = hostOf();
    await D.addDomain(board, host);
    expect((await D.domainJobs(later(6 * 24 * 60))).expired).toBe(0);
    expect(await D.domainJobs(later(7 * 24 * 60 + 1))).toMatchObject({ expired: 1, released: 1 });
    expect(await rowsFor(host)).toEqual([]);
    expect((await mails(board.id)).map((m) => [m.to, m.subject])).toEqual([[email, `${host} wasn’t connected`]]);
  });

  it("breaks a live domain whose TXT record is gone for two checks, and another board can then prove it", async () => {
    const { board } = await makeBoard();
    const host = await live(board);
    fake.setTxt(`_ductmap-challenge.${host}`, []);
    await D.domainJobs(later(6 * 60 + 1));
    expect(await rowOf(board.id)).toMatchObject({ status: "live", failures: 1 });
    await D.domainJobs(later(6 * 60 + 12));
    const broken = (await rowOf(board.id))!;
    expect(broken).toMatchObject({ status: "broken", provenAt: null });
    expect(broken.reason).toMatch(/TXT record/);
    expect(await findBoard(host)).toBeNull();
    expect((await mails(board.id)).at(-1)?.text).toMatch(/TXT record/);

    const { board: next } = await makeBoard();
    await D.addDomain(next, host);
    await prove(next, host);
    expect((await D.checkDomainNow(next, later(6 * 60 + 20))).custom?.status).toBe("live");
    expect(await rowOf(board.id)).toBeUndefined();
    // The domain stayed on Vercel throughout: passed on, never removed and added again.
    expect(fake.calls.filter((c) => c.startsWith("remove") || c.startsWith("add"))).toEqual([`add ${host}`]);
    await D.domainJobs(later(6 * 60 + 21));
    expect(fake.project.has(host)).toBe(true);
  });

  it("never adopts a domain already on the project that we didn't add, nor one Vercel refuses", async () => {
    const { board } = await makeBoard();
    const host = hostOf();
    fake.project.set(host, { name: host, apexName: host.split(".").slice(-2).join("."), verified: true, token: "x" });
    fake.setDns(host, true);
    fake.setCert(host);
    await D.addDomain(board, host);
    await prove(board, host);
    const v = await D.checkDomainNow(board, later(1));
    expect(v.custom).toMatchObject({ status: "pending", reason: expect.stringMatching(/outside Ductmap/) });
    expect(await findBoard(host)).toBeNull();
    expect((await rowOf(board.id))!.nextCheckAt.getTime()).toBeGreaterThan(Date.now() + 23 * 3600_000);

    const { board: b2 } = await makeBoard();
    const taken = hostOf();
    fake.otherProject.add(taken);
    await D.addDomain(b2, taken);
    await prove(b2, taken);
    expect((await D.checkDomainNow(b2, later(2))).custom?.reason).toMatch(/another Vercel project/);
    // Refused, so not ours: if it ever shows up on the project, it isn't adopted.
    expect((await rowOf(b2.id))?.addedAt).toBeNull();
    const { board: b3 } = await makeBoard();
    const foreign = hostOf();
    fake.refuse.set(foreign, 403);
    await D.addDomain(b3, foreign);
    await prove(b3, foreign);
    expect((await D.checkDomainNow(b3, later(3))).custom?.reason).toMatch(/another Vercel account/);

    // A live domain that turns out not to be ours on the project breaks; it doesn't stay live.
    const { board: b4 } = await makeBoard();
    const h4 = await live(b4);
    await db.update(schema.boardDomains).set({ addedAt: null, confirmedAt: null }).where(eq(schema.boardDomains.boardId, b4.id));
    expect(await D.checkRow((await rowOf(b4.id))!, later(7 * 60))).toBe("broken");
    expect(await rowOf(b4.id)).toMatchObject({ status: "broken", reason: expect.stringMatching(/outside Ductmap/) });
    expect((await reload(b4.id)).customDomain).toBeNull();
    expect(await findBoard(h4)).toBeNull();
  });

  it("adds a domain again after Vercel didn't answer, and takes it for ours only because we asked", async () => {
    const { board } = await makeBoard();
    const host = hostOf();
    fake.setDns(host, true);
    fake.setCert(host);
    await D.addDomain(board, host);
    await prove(board, host);
    fake.fail("add");
    expect((await D.checkDomainNow(board, later(1))).custom?.status).toBe("pending");
    expect((await rowOf(board.id))?.addedAt).not.toBeNull();
    // The add had landed after all (its answer was lost): the domain on the project is ours, since we asked for it.
    fake.project.set(host, { name: host, apexName: host.split(".").slice(-2).join("."), verified: true, token: "x" });
    expect((await D.domainJobs(later(10))).checked).toBe(1);
    expect(await rowOf(board.id)).toMatchObject({ status: "live", confirmedAt: expect.any(Date) });
  });

  it("keeps a domain as it was when Vercel or DNS doesn't answer, and alerts the operator about our setup once a day", async () => {
    const { board } = await makeBoard();
    const host = await live(board);
    fake.fail("config");
    expect(await D.checkRow((await rowOf(board.id))!, later(7 * 60))).toBeNull();
    fake.dnsDown = true;
    expect(await D.checkRow((await rowOf(board.id))!, later(7 * 60))).toBeNull();
    fake.dnsDown = false;
    expect(await rowOf(board.id)).toMatchObject({ status: "live", failures: 0 });
    expect((await reload(board.id)).customDomain).toBe(host);

    const day = new Date("2031-01-01T10:00:00Z");
    await db.delete(schema.billingAlerts).where(eq(schema.billingAlerts.key, "domains:config:2031-01-01"));
    fake.fail("get", vercelError(403, "forbidden", "Not authorized"));
    expect(await D.checkRow((await rowOf(board.id))!, day)).toBeNull();
    expect((await rowOf(board.id))?.status).toBe("live");
    const { board: b2 } = await makeBoard();
    await D.addDomain(b2, hostOf());
    await prove(b2, (await rowOf(b2.id))!.host);
    fake.fail("get", vercelError(404, "project_not_found", "Project not found"));
    await D.checkRow((await rowOf(b2.id))!, new Date(day.getTime() + 3600_000));
    expect((await rowOf(b2.id))?.reason).toMatch(/temporarily unavailable/);
    // A wrong project answers "not found" for every domain: a live one isn't taken for gone while the project isn't there.
    fake.project.delete(host);
    fake.projectGone = true;
    expect(await D.checkRow((await rowOf(board.id))!, new Date(day.getTime() + 2 * 3600_000))).toBeNull();
    expect(await rowOf(board.id)).toMatchObject({ status: "live", failures: 0 });
    expect(fake.calls.filter((c) => c === `add ${host}`)).toHaveLength(1);
    const alerts = await db.query.billingAlerts.findMany({ where: eq(schema.billingAlerts.key, "domains:config:2031-01-01") });
    expect(alerts).toHaveLength(1);
    const sent = await db.query.outbox.findMany({ where: eq(schema.outbox.kind, "domain_alert") });
    expect(sent.filter((m) => m.to === "ops@example.com").length).toBeGreaterThanOrEqual(1);
  });

  it("breaks a live domain after two failed checks, falls back, comes back, without an email for a flap", async () => {
    const { board } = await makeBoard();
    const host = await live(board);
    fake.setDns(host, false);
    expect((await D.domainJobs(later(6 * 60 + 1))).checked).toBe(1);
    expect(await rowOf(board.id)).toMatchObject({ status: "live", failures: 1 });
    expect((await reload(board.id)).customDomain).toBe(host);
    await D.domainJobs(later(6 * 60 + 12));
    expect(await rowOf(board.id)).toMatchObject({ status: "broken", failures: 2 });
    expect((await reload(board.id)).customDomain).toBeNull();
    expect(await findBoard(host)).toBeNull();
    expect((await findBoard(`${board.slug}.ductmap.app`))?.id).toBe(board.id);

    fake.setDns(host, true);
    await D.domainJobs(later(6 * 60 + 45));
    expect((await rowOf(board.id))?.status).toBe("live");
    expect((await reload(board.id)).customDomain).toBe(host);
    const sent = await mails(board.id);
    expect(sent.map((m) => m.subject)).toEqual([`${host} is live`, `${host} stopped working`]);
    expect(sent[1].text).toMatch(/CNAME or A record/);
  });

  it("breaks a live domain at once when Vercel stops verifying it, or no longer has it, and never adds it back", async () => {
    const { board } = await makeBoard();
    const host = await live(board);
    fake.project.get(host)!.verified = false;
    await D.checkRow((await rowOf(board.id))!, later(7 * 60));
    expect((await rowOf(board.id))?.status).toBe("broken");
    expect(await findBoard(host)).toBeNull();

    const { board: b2 } = await makeBoard();
    const h2 = await live(b2);
    fake.project.delete(h2);
    await D.checkRow((await rowOf(b2.id))!, later(7 * 60));
    expect(await rowOf(b2.id)).toMatchObject({ status: "broken", reason: expect.stringMatching(/taken off/) });
    expect(fake.project.has(h2)).toBe(false);
    expect(fake.calls.filter((c) => c === `add ${h2}`)).toHaveLength(1);
  });

  it("tells the owners a domain broke even when it broke within the hour of going live, once it stays broken", async () => {
    const { board } = await makeBoard();
    const host = await live(board);
    fake.project.get(host)!.verified = false;
    expect(await D.checkRow((await rowOf(board.id))!, later(10))).toBe("broken");
    expect((await mails(board.id)).map((m) => m.subject)).toEqual([`${host} is live`]);
    await D.checkRow((await rowOf(board.id))!, later(40));
    expect(await mails(board.id)).toHaveLength(1);
    await D.checkRow((await rowOf(board.id))!, later(75));
    expect((await mails(board.id)).map((m) => m.subject)).toEqual([`${host} is live`, `${host} stopped working`]);
  });

  it("brings nothing live for a board that left Pro, and breaks its live domain without an email", async () => {
    const { board } = await makeBoard();
    const host = hostOf();
    fake.setDns(host, true);
    fake.setCert(host);
    await D.addDomain(board, host);
    await prove(board, host);
    await db.update(schema.boards).set({ plan: "free" }).where(eq(schema.boards.id, board.id));
    expect(await D.checkRow((await rowOf(board.id))!, later(1))).toBeNull();
    expect(await rowOf(board.id)).toMatchObject({ status: "pending", reason: "Custom domains come with Pro." });
    expect(fake.project.has(host)).toBe(false);
    const calls = fake.calls.length;
    await D.checkDomainNow(await reload(board.id), later(2));
    expect(fake.calls.length).toBe(calls);

    const { board: b2 } = await makeBoard();
    const h2 = await live(b2);
    await db.update(schema.boards).set({ plan: "free" }).where(eq(schema.boards.id, b2.id));
    expect(await D.checkRow((await rowOf(b2.id))!, later(7 * 60))).toBe("broken");
    expect((await reload(b2.id)).customDomain).toBeNull();
    expect((await mails(b2.id)).map((m) => m.subject)).toEqual([`${h2} is live`]);
  });

  it("runs one check per domain at a time: two at once count once, and two on the first proof leave it live and ours", async () => {
    const { board } = await makeBoard();
    const host = await live(board);
    fake.setDns(host, false);
    const row = (await rowOf(board.id))!;
    const t = later(7 * 60);
    const results = await Promise.all([D.checkRow(row, t), D.checkRow(row, t)]);
    expect(results).toContain("live");
    expect(results).toContain(null);
    expect(await rowOf(board.id)).toMatchObject({ status: "live", failures: 1, checkingUntil: null });

    // The first proof, seen by the cron and by "Check now" at once, while Vercel is adding the domain.
    const { board: b2 } = await makeBoard();
    const h2 = hostOf();
    fake.setDns(h2, true);
    fake.setCert(h2);
    await D.addDomain(b2, h2);
    await prove(b2, h2);
    const release = fake.hold("add");
    const cron = D.checkRow((await rowOf(b2.id))!, later(8 * 60));
    await vi.waitFor(() => expect(fake.calls).toContain(`add ${h2}`));
    const calls = fake.calls.length;
    expect((await D.checkDomainNow(b2, later(8 * 60 + 1))).custom?.status).toBe("pending");
    expect(await D.checkRow((await rowOf(b2.id))!, later(8 * 60 + 1))).toBeNull();
    expect(fake.calls.length).toBe(calls);
    release();
    expect(await cron).toBe("live");
    expect(await rowOf(b2.id)).toMatchObject({ status: "live", addedAt: expect.any(Date), confirmedAt: expect.any(Date), checkingUntil: null });
    await D.removeDomain(b2);
    expect(fake.project.has(h2)).toBe(false);
    expect(await rowsFor(h2)).toEqual([]);
  });

  it("takes off a domain removed while Vercel was adding it, and leaves one whose add was refused", async () => {
    const { board } = await makeBoard();
    const host = hostOf();
    fake.setDns(host, true);
    await D.addDomain(board, host);
    await prove(board, host);
    let release = fake.hold("add");
    let checking = D.checkRow((await rowOf(board.id))!, later(8 * 60));
    await vi.waitFor(() => expect(fake.calls).toContain(`add ${host}`));
    await D.removeDomain(board);
    // Still being added: the row waits for the add's outcome before anything is taken off.
    expect(await rowsFor(host)).toHaveLength(1);
    expect(fake.calls).not.toContain(`remove ${host}`);
    release();
    expect(await checking).toBeNull();
    expect(fake.project.has(host)).toBe(false);
    expect(await D.releaseDomains(later(8 * 60 + 5))).toBe(1);
    expect(await rowsFor(host)).toEqual([]);

    // Someone put it on the project by hand while we asked: Vercel refuses ours, and theirs stays.
    const { board: b2 } = await makeBoard();
    const h2 = hostOf();
    await D.addDomain(b2, h2);
    await prove(b2, h2);
    release = fake.hold("add");
    checking = D.checkRow((await rowOf(b2.id))!, later(9 * 60));
    await vi.waitFor(() => expect(fake.calls).toContain(`add ${h2}`));
    fake.project.set(h2, { name: h2, apexName: h2.split(".").slice(-2).join("."), verified: true, token: "x" });
    await D.removeDomain(b2);
    release();
    expect(await checking).toBeNull();
    expect(await D.releaseDomains(later(9 * 60 + 5))).toBe(1);
    expect(await rowsFor(h2)).toEqual([]);
    expect(fake.project.has(h2)).toBe(true);
    expect(fake.calls).not.toContain(`remove ${h2}`);
  });

  it("removes a domain at once, and the jobs finish taking it off Vercel when it didn't answer", async () => {
    const { board } = await makeBoard();
    const host = await live(board);
    const v = await D.removeDomain(board);
    expect(v.custom).toBeNull();
    expect(fake.project.has(host)).toBe(false);
    expect(await rowsFor(host)).toEqual([]);
    expect(await findBoard(host)).toBeNull();
    expect((await reload(board.id)).customDomain).toBeNull();

    const again = await live(board, hostOf());
    fake.fail("remove");
    await D.removeDomain(board);
    expect((await reload(board.id)).customDomain).toBeNull();
    expect((await rowsFor(again))[0]).toMatchObject({ boardId: null });
    expect(fake.project.has(again)).toBe(true);
    // While it's coming off Vercel, nobody can add it.
    await expect(D.addDomain((await makeBoard()).board, again)).rejects.toThrow(/being disconnected/);
    expect((await D.domainJobs(later(6))).released).toBe(1);
    expect(fake.project.has(again)).toBe(false);
    expect(await rowsFor(again)).toEqual([]);
  });

  it("drops the domain of a board no longer on Pro, billing on or off", async () => {
    const { board, email } = await makeBoard("paid");
    const host = await live(board);
    await db.update(schema.boards).set({ plan: "free" }).where(eq(schema.boards.id, board.id));
    expect(await D.domainJobs(later(1))).toMatchObject({ dropped: 1, released: 1 });
    expect((await reload(board.id)).customDomain).toBeNull();
    expect(fake.project.has(host)).toBe(false);
    expect((await mails(board.id)).at(-1)).toMatchObject({ to: email, subject: `${host} was disconnected` });
  });

  it("lets go of a deleted board's domain", async () => {
    const { board } = await makeBoard();
    const host = await live(board);
    // As Settings → Data deletes it: the domain is let go in the delete's transaction.
    await db.transaction(async (tx) => {
      await D.detach(board.id, tx);
      await tx.delete(schema.boards).where(eq(schema.boards.id, board.id));
    });
    expect((await rowsFor(host))[0]).toMatchObject({ boardId: null });
    expect(await findBoard(host)).toBeNull();
    expect(await D.releaseDomains(later(1))).toBe(1);
    expect(fake.project.has(host)).toBe(false);
    expect(await rowsFor(host)).toEqual([]);

    // Deleted some other way, the foreign key still lets go of it; it comes off Vercel by its next check at the latest.
    const other = (await makeBoard()).board;
    const second = await live(other);
    await db.delete(schema.boards).where(eq(schema.boards.id, other.id));
    expect((await rowsFor(second))[0]).toMatchObject({ boardId: null });
    expect(await D.releaseDomains(later(6 * 60 + 1))).toBe(1);
    expect(fake.project.has(second)).toBe(false);
  });

  it("lets only one of two processes release a domain", async () => {
    const { board } = await makeBoard();
    const host = await live(board);
    await D.detach(board.id);
    const t = later(1);
    const [a, b] = await Promise.all([D.releaseDomains(t), D.releaseDomains(t)]);
    expect(a + b).toBe(1);
    expect(fake.calls.filter((c) => c === `remove ${host}`)).toHaveLength(1);
  });

  it("puts off a row whose check fails, and checks the others", async () => {
    const { board: b1 } = await makeBoard();
    const { board: b2 } = await makeBoard();
    await D.addDomain(b1, hostOf());
    await D.addDomain(b2, hostOf());
    await db.update(schema.boardDomains).set({ nextCheckAt: new Date(0) }).where(eq(schema.boardDomains.boardId, b1.id));
    await db.update(schema.boardDomains).set({ nextCheckAt: new Date(1) }).where(eq(schema.boardDomains.boardId, b2.id));
    // The first row's check throws past its own handling (here: logging its DNS failure throws).
    fake.fail("txt");
    vi.mocked(console.error).mockImplementationOnce(() => {
      throw new Error("boom");
    });
    const t = later(2);
    expect((await D.domainJobs(t)).checked).toBe(1);
    expect((await rowOf(b1.id))!.nextCheckAt.getTime()).toBe(t.getTime() + 5 * 60_000);
    expect((await rowOf(b2.id))!.checkedAt?.getTime()).toBe(t.getTime());
  });

  it("says custom domains are off without Vercel's settings", async () => {
    const { board } = await makeBoard();
    const token = process.env.VERCEL_API_TOKEN;
    delete process.env.VERCEL_API_TOKEN;
    try {
      expect((await D.domainView(board)).on).toBe(false);
      await expect(D.addDomain(board, hostOf())).rejects.toThrow(/aren’t set up/);
    } finally {
      process.env.VERCEL_API_TOKEN = token;
    }
  });

  it("lists the live custom domain in robots.txt and sitemap.xml, whichever host asked", async () => {
    const { board } = await makeBoard();
    requestHost = `${board.slug}.ductmap.app`;
    expect((await crawlTarget())?.origin).toBe(`https://${board.slug}.ductmap.app`);
    const host = await live(board);
    expect((await crawlTarget())?.origin).toBe(`https://${host}`);
    requestHost = `${host}, proxy.internal`;
    expect((await crawlTarget())?.origin).toBe(`https://${host}`);
  });

  describe("before turning it on", () => {
    const alertsOn = (key: string) => db.query.billingAlerts.findMany({ where: eq(schema.billingAlerts.key, key) });
    const alertMails = () => db.query.outbox.findMany({ where: eq(schema.outbox.kind, "domain_alert") });

    it("breaks a live domain whose DNS stops answering when Vercel and HTTPS say it's down too, and tells the owner", async () => {
      const { board } = await makeBoard();
      const host = await live(board);
      // The owner dropped the DNS zone: our TXT lookup gets no answer, Vercel sees no record, HTTPS doesn't answer.
      fake.dnsDown = true;
      fake.setDns(host, false);
      fake.setCert(host, false);
      expect(await D.checkRow((await rowOf(board.id))!, later(7 * 60))).toBe("live");
      expect(await rowOf(board.id)).toMatchObject({ status: "live", failures: 1 });
      expect(await D.checkRow((await rowOf(board.id))!, later(7 * 60 + 11))).toBe("broken");
      expect((await reload(board.id)).customDomain).toBeNull();
      expect(await findBoard(host)).toBeNull();
      expect((await mails(board.id)).map((m) => m.subject)).toEqual([`${host} is live`, `${host} stopped working`]);

      // Records and HTTPS back but DNS still silent about the token: not live again until the token is seen.
      fake.setDns(host, true);
      fake.setCert(host);
      await D.checkRow((await rowOf(board.id))!, later(7 * 60 + 45));
      expect((await rowOf(board.id))?.status).toBe("broken");
      fake.dnsDown = false;
      expect(await D.checkRow((await rowOf(board.id))!, later(7 * 60 + 80))).toBe("live");
      expect((await rowOf(board.id))?.dnsSilentSince).toBeNull();
    });

    it("lets a live domain's proof lapse after an hour of DNS not answering, and never takes no answer for proof", async () => {
      const { board } = await makeBoard();
      const host = await live(board);
      fake.dnsDown = true;
      const t = later(7 * 60);
      // Everything else checks out: a while without an answer keeps it as it was.
      expect(await D.checkRow((await rowOf(board.id))!, t)).toBeNull();
      expect(await rowOf(board.id)).toMatchObject({ status: "live", failures: 0, dnsSilentSince: t });
      expect(await D.checkRow((await rowOf(board.id))!, new Date(t.getTime() + 30 * 60_000))).toBeNull();
      expect(await rowOf(board.id)).toMatchObject({ status: "live", failures: 0, dnsSilentSince: t });
      // After an hour the token counts as gone: two failed checks and it breaks, losing its proof; the owner hears.
      expect(await D.checkRow((await rowOf(board.id))!, new Date(t.getTime() + 61 * 60_000))).toBe("live");
      expect(await rowOf(board.id)).toMatchObject({ status: "live", failures: 1 });
      expect(await D.checkRow((await rowOf(board.id))!, new Date(t.getTime() + 72 * 60_000))).toBe("broken");
      expect(await rowOf(board.id)).toMatchObject({ status: "broken", provenAt: null, unprovenSince: expect.any(Date) });
      expect((await mails(board.id)).at(-1)?.subject).toBe(`${host} stopped working`);

      // An unproven domain is never proven by DNS not answering.
      const { board: b2 } = await makeBoard();
      const h2 = hostOf();
      fake.setDns(h2, true);
      fake.setCert(h2);
      await D.addDomain(b2, h2);
      await prove(b2, h2);
      const t2 = later(8 * 60);
      await D.checkRow((await rowOf(b2.id))!, t2);
      await D.checkRow((await rowOf(b2.id))!, new Date(t2.getTime() + 2 * 3600_000));
      expect(await rowOf(b2.id)).toMatchObject({ status: "pending", provenAt: null });
      expect(fake.calls).not.toContain(`add ${h2}`);
    });

    it("keeps a let-go domain's row while the Vercel project isn't there, alerts the operator, and finishes once it's back", async () => {
      const day = new Date("2032-03-01T10:00:00Z");
      await db.delete(schema.billingAlerts).where(eq(schema.billingAlerts.key, "domains:config:2032-03-01"));
      const { board } = await makeBoard();
      const host = await live(board);
      // A wrong VERCEL_PROJECT_ID answers "not there" for every domain: that isn't taken for done.
      fake.projectGone = true;
      await D.removeDomain(board, day);
      expect((await reload(board.id)).customDomain).toBeNull();
      expect(await rowsFor(host)).toMatchObject([{ boardId: null }]);
      expect(fake.project.has(host)).toBe(true);
      expect(await alertsOn("domains:config:2032-03-01")).toHaveLength(1);

      // An add whose answer was lost, let go the same way: Vercel "doesn't have it" isn't believed either.
      fake.projectGone = false;
      const { board: b2 } = await makeBoard();
      const h2 = await live(b2);
      await db.update(schema.boardDomains).set({ confirmedAt: null }).where(eq(schema.boardDomains.boardId, b2.id));
      fake.projectGone = true;
      await D.removeDomain(b2, day);
      expect(await rowsFor(h2)).toMatchObject([{ boardId: null }]);
      expect(fake.project.has(h2)).toBe(true);

      fake.projectGone = false;
      expect(await D.releaseDomains(new Date(day.getTime() + 31 * 60_000))).toBe(2);
      expect(fake.project.has(host)).toBe(false);
      expect(fake.project.has(h2)).toBe(false);
      expect(await rowsFor(host)).toEqual([]);
      expect(await rowsFor(h2)).toEqual([]);
    });

    it("asks whether the project is there once per run when let-go domains are already gone from Vercel", async () => {
      const { board: b1 } = await makeBoard();
      const { board: b2 } = await makeBoard();
      const h1 = await live(b1);
      const h2 = await live(b2);
      // Taken off the project by hand, then disconnected.
      fake.project.delete(h1);
      fake.project.delete(h2);
      await D.detach(b1.id);
      await D.detach(b2.id);
      const before = fake.calls.length;
      expect(await D.releaseDomains(later(1))).toBe(2);
      expect(await rowsFor(h1)).toEqual([]);
      expect(await rowsFor(h2)).toEqual([]);
      expect(fake.calls.slice(before).filter((c) => c.startsWith("projectFound"))).toHaveLength(1);
    });

    it("alerts the operator when taking a let-go domain off Vercel has failed for over a day", async () => {
      const day = new Date("2032-04-01T10:00:00Z");
      await db.delete(schema.billingAlerts).where(eq(schema.billingAlerts.key, "domains:release:2032-04-02"));
      const { board } = await makeBoard();
      const host = await live(board);
      const odd = () => fake.fail("remove", vercelError(400, "something_new", "Something new"));
      odd();
      await D.removeDomain(board, day);
      expect(await rowsFor(host)).toMatchObject([{ boardId: null, releaseFailingSince: day }]);
      odd();
      expect(await D.releaseDomains(new Date(day.getTime() + 3600_000))).toBe(0);
      expect((await alertMails()).some((m) => m.text.includes(host))).toBe(false);
      const next = new Date(day.getTime() + DAY + 3600_000);
      odd();
      expect(await D.releaseDomains(next)).toBe(0);
      expect(await alertsOn("domains:release:2032-04-02")).toHaveLength(1);
      expect((await alertMails()).some((m) => m.to === "ops@example.com" && m.text.includes(host))).toBe(true);
      expect(await D.releaseDomains(new Date(next.getTime() + 6 * 60_000))).toBe(1);
      expect(await rowsFor(host)).toEqual([]);
    });

    it("clears our stamps when a retried add is refused, so the domain is never taken for ours later", async () => {
      const { board } = await makeBoard();
      const host = hostOf();
      fake.setDns(host, true);
      fake.setCert(host);
      await D.addDomain(board, host);
      await prove(board, host);
      fake.fail("add");
      await D.checkRow((await rowOf(board.id))!, later(1));
      expect(await rowOf(board.id)).toMatchObject({ addedAt: expect.any(Date), confirmedAt: null });
      // Meanwhile the domain went onto another Vercel project: the retry is refused, and it isn't on ours.
      fake.otherProject.add(host);
      await D.checkRow((await rowOf(board.id))!, later(10));
      expect(await rowOf(board.id)).toMatchObject({ addedAt: null, confirmedAt: null, reason: expect.stringMatching(/another Vercel project/) });
      // Later someone puts it on our project by hand: not adopted, and not taken off when the board lets go.
      fake.otherProject.delete(host);
      fake.project.set(host, { name: host, apexName: host.split(".").slice(-2).join("."), verified: true, token: "x" });
      await D.checkRow((await rowOf(board.id))!, later(25 * 60));
      expect(await rowOf(board.id)).toMatchObject({ status: "pending", reason: expect.stringMatching(/outside Ductmap/) });
      expect(await findBoard(host)).toBeNull();
      await D.removeDomain(board, later(25 * 60 + 1));
      expect(await rowsFor(host)).toEqual([]);
      expect(fake.calls).not.toContain(`remove ${host}`);
      expect(fake.project.has(host)).toBe(true);
    });

    it("lets proof lapse on a refused domain whose TXT record is gone, and adds nothing to Vercel without it", async () => {
      const { board } = await makeBoard();
      const host = hostOf();
      fake.setDns(host, true);
      fake.otherProject.add(host);
      await D.addDomain(board, host);
      await prove(board, host);
      await D.checkRow((await rowOf(board.id))!, later(1));
      expect(await rowOf(board.id)).toMatchObject({ provenAt: expect.any(Date), reason: expect.stringMatching(/another Vercel project/) });
      // The owner gives up on it: the TXT record goes, and the domain comes free elsewhere.
      fake.setTxt(`_ductmap-challenge.${host}`, []);
      fake.otherProject.delete(host);
      await D.checkRow((await rowOf(board.id))!, later(25 * 60));
      expect(fake.calls.filter((c) => c === `add ${host}`)).toHaveLength(1);
      expect(fake.project.has(host)).toBe(false);
      expect(await rowOf(board.id)).toMatchObject({ status: "pending", provenAt: null, unprovenSince: expect.any(Date) });
      // Another board can add it now.
      const { board: b2 } = await makeBoard();
      expect((await D.addDomain(b2, host)).custom?.host).toBe(host);
    });

    it("lets proof lapse on a domain parked as set up outside Ductmap once its TXT record is gone, and alerts the operator while it stays there", async () => {
      const day = new Date("2032-05-01T10:00:00Z");
      await db.delete(schema.billingAlerts).where(eq(schema.billingAlerts.key, "domains:outside:2032-05-01"));
      const { board } = await makeBoard();
      const host = hostOf();
      fake.project.set(host, { name: host, apexName: host.split(".").slice(-2).join("."), verified: true, token: "x" });
      fake.setDns(host, true);
      await D.addDomain(board, host);
      await prove(board, host);
      await D.checkRow((await rowOf(board.id))!, day);
      expect(await rowOf(board.id)).toMatchObject({ provenAt: expect.any(Date), reason: expect.stringMatching(/outside Ductmap/) });
      expect(await alertsOn("domains:outside:2032-05-01")).toHaveLength(0);
      // Still there on the next checks: the operator hears, once a day.
      await D.checkRow((await rowOf(board.id))!, new Date(day.getTime() + 3600_000));
      await D.checkRow((await rowOf(board.id))!, new Date(day.getTime() + 2 * 3600_000));
      expect(await alertsOn("domains:outside:2032-05-01")).toHaveLength(1);
      expect((await alertMails()).some((m) => m.text.includes(host))).toBe(true);

      fake.setTxt(`_ductmap-challenge.${host}`, []);
      await D.checkRow((await rowOf(board.id))!, new Date(day.getTime() + 3 * 3600_000));
      expect(await rowOf(board.id)).toMatchObject({ provenAt: null, unprovenSince: expect.any(Date), reason: expect.stringMatching(/outside Ductmap/) });
      const { board: b2 } = await makeBoard();
      expect((await D.addDomain(b2, host)).custom?.host).toBe(host);
      expect(await D.expireUnproven(new Date(day.getTime() + 8 * DAY))).toBeGreaterThanOrEqual(1);
      expect(await rowOf(board.id)).toBeUndefined();
    });

    it("breaks a live domain whose TXT record is gone even while Vercel can't be asked", async () => {
      const { board } = await makeBoard();
      const host = await live(board);
      fake.setTxt(`_ductmap-challenge.${host}`, []);
      fake.fail("get");
      await D.checkRow((await rowOf(board.id))!, later(7 * 60));
      expect(await rowOf(board.id)).toMatchObject({ status: "live", failures: 1 });
      fake.fail("get");
      expect(await D.checkRow((await rowOf(board.id))!, later(7 * 60 + 11))).toBe("broken");
      expect(await rowOf(board.id)).toMatchObject({ status: "broken", provenAt: null, unprovenSince: expect.any(Date) });
      expect(await findBoard(host)).toBeNull();
      expect((await mails(board.id)).at(-1)?.subject).toBe(`${host} stopped working`);
    });

    it("doesn't alert the operator about a domain outside Ductmap on the check that finds its TXT record gone", async () => {
      const day = new Date("2032-06-01T10:00:00Z");
      await db.delete(schema.billingAlerts).where(eq(schema.billingAlerts.key, "domains:outside:2032-06-01"));
      const { board } = await makeBoard();
      const host = hostOf();
      fake.project.set(host, { name: host, apexName: host.split(".").slice(-2).join("."), verified: true, token: "x" });
      fake.setDns(host, true);
      await D.addDomain(board, host);
      await prove(board, host);
      await D.checkRow((await rowOf(board.id))!, day);
      expect(await rowOf(board.id)).toMatchObject({ reason: expect.stringMatching(/outside Ductmap/) });
      fake.setTxt(`_ductmap-challenge.${host}`, []);
      await D.checkRow((await rowOf(board.id))!, new Date(day.getTime() + 3600_000));
      expect(await rowOf(board.id)).toMatchObject({ provenAt: null });
      expect(await alertsOn("domains:outside:2032-06-01")).toHaveLength(0);
    });

    it("forgets it added a domain taken off Vercel by hand, so one put back there by hand is neither adopted nor removed", async () => {
      const { board } = await makeBoard();
      const host = await live(board);
      fake.project.delete(host);
      await D.checkRow((await rowOf(board.id))!, later(7 * 60));
      expect(await rowOf(board.id)).toMatchObject({ status: "broken", addedAt: null, confirmedAt: null });
      // Put back on the project by hand for something else: it's outside Ductmap now.
      fake.project.set(host, { name: host, apexName: host.split(".").slice(-2).join("."), verified: true, token: "x" });
      await D.checkRow((await rowOf(board.id))!, later(8 * 60));
      expect(await rowOf(board.id)).toMatchObject({ status: "broken", reason: expect.stringMatching(/outside Ductmap/), addedAt: null });
      await D.removeDomain(board, later(8 * 60 + 1));
      await D.releaseDomains(later(8 * 60 + 2));
      expect(await rowsFor(host)).toEqual([]);
      expect(fake.calls).not.toContain(`remove ${host}`);
      expect(fake.project.has(host)).toBe(true);
    });

    it("forgets an add that never reached Vercel once the TXT record is gone", async () => {
      const { board } = await makeBoard();
      const host = hostOf();
      fake.setDns(host, true);
      await D.addDomain(board, host);
      await prove(board, host);
      fake.fail("add");
      await D.checkRow((await rowOf(board.id))!, later(1));
      expect(await rowOf(board.id)).toMatchObject({ addedAt: expect.any(Date) });
      fake.setTxt(`_ductmap-challenge.${host}`, []);
      await D.checkRow((await rowOf(board.id))!, later(10));
      expect(await rowOf(board.id)).toMatchObject({ provenAt: null, addedAt: null, confirmedAt: null });
      expect(fake.project.has(host)).toBe(false);
    });
  });

  const get = (target: string, method = "GET", forwarded?: string) =>
    proxy(new NextRequest(target, { method, headers: { host: new URL(target).host, ...(forwarded && { "x-forwarded-host": forwarded }) } }));
  const rewrite = (r: Response) => r.headers.get("x-middleware-rewrite");

  describe("the proxy", () => {
    it("serves a custom host only once it's live, and sends the free link there for a while", async () => {
      const { board: waiting } = await makeBoard();
      const pending = hostOf();
      await D.addDomain(waiting, pending);
      expect(rewrite(await get(`https://${pending}/`))).toContain("/_ductmap/no-board");

      const { board } = await makeBoard();
      const host = await live(board);
      expect(rewrite(await get(`https://${host}/requests`))).toContain(`/s/${host}/requests`);
      // The first of a forwarded list is the host asked for.
      expect(rewrite(await get(`https://internal.example/requests`, "GET", `${host}, internal.example`))).toContain(`/s/${host}/requests`);

      const free = await get(`https://${board.slug}.ductmap.app/changelog?tag=x`);
      expect(free.status).toBe(307);
      expect(free.headers.get("location")).toBe(`https://${host}/changelog?tag=x`);
      expect(free.headers.get("cache-control")).toBe("private, max-age=60");
      // A form posted from a page loaded on the free link isn't redirected.
      expect((await get(`https://${board.slug}.ductmap.app/requests`, "POST")).status).not.toBe(307);

      // Disconnecting forgets the host and the free link in this process at once.
      await D.removeDomain(board);
      expect(rewrite(await get(`https://${host}/requests`))).toContain("/_ductmap/no-board");
      const back = await get(`https://${board.slug}.ductmap.app/changelog`);
      expect(back.status).not.toBe(307);
      expect(rewrite(back)).toContain(`/s/${board.slug}.ductmap.app/changelog`);
    });

    it("answers a suspended board's pages and feed with the unavailable page, on both hosts, and lets crawlers see it", async () => {
      const { forgetHosts } = await import("@/lib/host-cache");
      const { board } = await makeBoard();
      const host = await live(board);
      await db.update(schema.boards).set({ suspendedAt: new Date() }).where(eq(schema.boards.id, board.id));
      forgetHosts(host, `${board.slug}.ductmap.app`);
      for (const target of [`https://${host}/requests`, `https://${host}/changelog.rss`, `https://${board.slug}.ductmap.app/`]) {
        const res = await get(target);
        expect(res.status, target).not.toBe(307); // no redirect to the custom domain first
        expect(rewrite(res), target).toContain("/unavailable");
      }
      requestHost = host;
      expect(await crawlTarget()).toBeNull();
      const { suspendedHere } = await import("./crawl");
      expect(await suspendedHere()).toBe(true);
      await db.update(schema.boards).set({ suspendedAt: null }).where(eq(schema.boards.id, board.id));
      forgetHosts(host, `${board.slug}.ductmap.app`);
      expect(await suspendedHere()).toBe(false);
      expect(rewrite(await get(`https://${host}/requests`))).toContain(`/s/${host}/requests`);
    });

    it("keeps the team's pages and sign-in off a custom host", async () => {
      const { board } = await makeBoard();
      const host = await live(board);
      const admin = await get(`https://${host}/admin/settings`);
      expect(admin.status).toBe(307);
      expect(admin.headers.get("location")).toBe("https://ductmap.com/admin/settings");
      expect((await get(`https://${host}/api/auth/session`)).status).toBe(404);
      expect((await get(`https://${host}/api/mcp`)).status).toBe(404);
    });
  });
});
