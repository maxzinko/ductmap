/**
 * Database tests for cloud billing's shell: the trial, checkout, and what webhook events, the repair job and deleting
 * a board do with the database's locks and rows. The policy itself is tested on its own (src/lib/billing-rules.test.ts);
 * these check that it's fetched for, locked around and carried out. Stripe is a fake account (./stripe-fake.ts).
 * They run only when TEST_DATABASE_URL points at a throwaway Postgres with the migrations applied (`npm run test:db`).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type Stripe from "stripe";
import { eq, sql } from "drizzle-orm";
import type { Draft } from "@/lib/signup";
import { errors, fakeStripe } from "./stripe-fake";

vi.mock("next/cache", () => ({ updateTag: () => {}, revalidateTag: () => {} }));

const url = process.env.TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url;

describe.runIf(!!url)("billing (database)", () => {
  let db: (typeof import("@/db"))["db"];
  let schema: (typeof import("@/db"))["schema"];
  let B: typeof import("./billing");
  let R: typeof import("./billing-reconcile");
  let S: typeof import("./signup");
  let L: typeof import("@/lib/signup");
  const saved = { ...process.env };
  let fake = fakeStripe();

  beforeAll(async () => {
    process.env.DUCTMAP_MODE = "cloud";
    process.env.STRIPE_SECRET_KEY = "sk_test_fake";
    process.env.BILLING_ALERT_EMAIL = "ops@example.com";
    ({ db, schema } = await import("@/db"));
    B = await import("./billing");
    R = await import("./billing-reconcile");
    S = await import("./signup");
    L = await import("@/lib/signup");
  });
  beforeEach(() => {
    fake = fakeStripe();
    B.setStripeForTests(fake.client);
    vi.spyOn(console, "info").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterAll(() => {
    B.setStripeForTests(null);
    process.env = saved;
  });

  const unique = () => `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  const day = 86_400_000;

  function draft(slug: string): Draft {
    return {
      ...L.emptyDraft(),
      step: "account",
      site: { url: "https://harbor.app/", name: "Harbor", tagline: "Invoicing", color: "#0d9488", logoUrl: null },
      slug,
      statuses: { backlog: "Ideas", planned: "Up next", progress: "Building", done: "Live" },
      items: [],
    };
  }

  /** A new cloud board, signed up `daysAgo` days ago (so its trial may be over). */
  async function signUp(daysAgo = 30) {
    const now = new Date(Date.now() - daysAgo * day);
    const [u] = await db
      .insert(schema.users)
      .values({ name: "Maya", email: `${unique()}@example.com`, emailVerified: true })
      .returning();
    const r = await S.finishDraft({ id: u.id, email: u.email }, await S.createDraft(draft(unique()), now), now);
    return { boardId: r.boardId, email: u.email, customer: `cus_${unique()}` };
  }

  const board = (id: string) => db.query.boards.findFirst({ where: (b, { eq }) => eq(b.id, id) });
  const billing = (id: string) => db.query.boardBilling.findFirst({ where: (b, { eq }) => eq(b.boardId, id) });
  const alerts = (sub: string) => db.query.billingAlerts.findMany({ where: (a, { eq }) => eq(a.subscriptionId, sub) });

  /** One of this deployment's subscriptions for the board. */
  const ours = (b: { boardId: string; customer: string }, over: Parameters<typeof fake.subscription>[0] = {}) =>
    fake.subscription({ customer: b.customer, metadata: { board_id: b.boardId, ductmap_instance: B.instanceTag() }, ...over });

  const event = (type: string, object: unknown) => ({ id: `evt_${unique()}`, type, data: { object } }) as unknown as Stripe.Event;
  const created = (s: Stripe.Subscription) => B.handleEvent(event("customer.subscription.created", s));
  const invoicePaid = (inv: {
    id: string;
    status_transitions: { paid_at: number | null };
    amount_paid: number;
    currency: string;
    parent: unknown;
    created: number;
  }) => B.handleEvent(event("invoice.paid", inv));

  /** The delete's transaction, as Settings runs it; `then` runs inside it, after billing's part. Returns what to close. */
  const deleteTx = (id: string, then: () => Promise<void> = async () => {}, budgetMs?: number) =>
    db.transaction(async (tx) => {
      const row = await B.lockBilling(tx, id);
      await tx.delete(schema.boards).where(eq(schema.boards.id, id));
      const closing = await B.endBilling(tx, id, row, new Date(), budgetMs);
      await then();
      return closing;
    });
  /** Deletes a board the way Settings does (src/app/admin/settings/actions.ts → deleteBoard): closes once it commits. */
  const deleteBoard = async (id: string) => {
    await B.closeAfterDelete(await deleteTx(id));
  };

  /** Polls `check` (every few milliseconds, for up to 5 seconds) until it's true. */
  async function until(check: () => boolean | Promise<boolean>) {
    for (const end = Date.now() + 5000; Date.now() < end; await new Promise((r) => setTimeout(r, 5))) if (await check()) return;
    throw new Error("Never happened.");
  }
  /** Some database session is waiting for an advisory lock: a webhook queued behind a board's lock. */
  const waitingOnLock = async () => (await waiters()) > 0;
  const waiters = async () => {
    const [r] = await db.execute<{ n: number }>(
      sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock' and wait_event = 'advisory'`,
    );
    return r.n;
  };
  /** Holds a board's lock, as another process would, and does something under it before letting go. */
  async function holdLock(boardId: string) {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let held = false;
    let underLock = async () => {};
    const done = db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`billing:${boardId}`}))`);
      held = true;
      await gate;
      await underLock();
    });
    await until(() => held);
    return (then: () => Promise<void> = async () => {}) => {
      underLock = then;
      release();
      return done;
    };
  }
  const closure = (sub: string) => db.query.billingClosures.findFirst({ where: (c, { eq }) => eq(c.subscriptionId, sub) });
  const refunds = () => fake.log.filter((x) => x.startsWith("refund"));
  const quiet = () => vi.spyOn(console, "error").mockImplementation(() => {});
  const inSix = () => new Date(Date.now() + 6 * 60_000);

  describe("the trial", () => {
    it("starts a new cloud board on 14 days of Pro, emails the owner three days before the end, once, then moves it to Free", async () => {
      const start = new Date();
      const [u] = await db
        .insert(schema.users)
        .values({ name: "Maya", email: `${unique()}@example.com`, emailVerified: true })
        .returning();
      const { boardId } = await S.finishDraft({ id: u.id, email: u.email }, await S.createDraft(draft(unique()), start), start);
      expect((await board(boardId))?.plan).toBe("paid");
      expect((await billing(boardId))?.trialEndsAt?.getTime()).toBe(start.getTime() + 14 * day);

      const trialMail = () => db.query.outbox.findMany({ where: (o, { and, eq }) => and(eq(o.boardId, boardId), eq(o.kind, "trial")) });
      await B.trialJobs(new Date(start.getTime() + 10 * day));
      expect(await trialMail()).toHaveLength(0);
      await Promise.all([B.trialJobs(new Date(start.getTime() + 12 * day)), B.trialJobs(new Date(start.getTime() + 12 * day + 60_000))]);
      const sent = await trialMail();
      expect(sent.map((m) => m.to)).toEqual([u.email]);
      expect(sent[0].subject).toContain("ends in 2 days");
      expect((await board(boardId))?.plan).toBe("paid");

      await B.trialJobs(new Date(start.getTime() + 15 * day));
      expect((await board(boardId))?.plan).toBe("free");
    });

    it("gives no trial when billing is off", async () => {
      delete process.env.STRIPE_SECRET_KEY;
      try {
        const b = await signUp(0);
        expect((await board(b.boardId))?.plan).toBe("free");
        expect(await billing(b.boardId)).toBeUndefined();
      } finally {
        process.env.STRIPE_SECRET_KEY = "sk_test_fake";
      }
    });
  });

  describe("boards made before billing", () => {
    /** A board signed up while billing was off: no billing row, on Free. */
    async function before() {
      delete process.env.STRIPE_SECRET_KEY;
      try {
        return await signUp(60);
      } finally {
        process.env.STRIPE_SECRET_KEY = "sk_test_fake";
      }
    }
    /** Runs the backfill until it has nothing left (earlier tests leave boards without a row), at most a few times. */
    async function drain(now = new Date()) {
      let total = 0;
      for (let i = 0; i < 20; i++) {
        const n = await B.backfillTrials(now);
        if (!n) return total;
        total += n;
      }
      throw new Error("The backfill never ran dry.");
    }
    const trialMail = (boardId: string) => db.query.outbox.findMany({ where: (o, { and, eq }) => and(eq(o.boardId, boardId), eq(o.kind, "trial")) });

    it("gives each one the trial new boards get, from when billing is on, emails its owners once, and leaves every other board alone", async () => {
      await drain();
      const old = await before();
      expect((await board(old.boardId))?.plan).toBe("free");
      expect(await billing(old.boardId)).toBeUndefined();
      // Started a checkout and left it before the backfill reached it: only a Stripe customer on its row.
      const left = await before();
      await db.insert(schema.boardBilling).values({ boardId: left.boardId, stripeCustomerId: left.customer });
      // Signed up after the key was set: its own trial from sign-up.
      const fresh = await signUp(1);
      const freshEnds = (await billing(fresh.boardId))?.trialEndsAt;
      // A trial that ended, and a comped board.
      const ended = await signUp(30);
      await B.trialJobs();
      expect((await board(ended.boardId))?.plan).toBe("free");
      const comped = await before();
      await db.insert(schema.boardBilling).values({ boardId: comped.boardId, comped: true });
      await B.syncPlan(comped.boardId);
      // One that subscribed before the backfill reached it.
      const subbed = await before();
      await created(ours(subbed));
      expect((await board(subbed.boardId))?.plan).toBe("paid");

      const now = new Date();
      // Two runs at once (two cron calls, or the cron and a process's timer) still start each trial once.
      await Promise.all([B.backfillTrials(now), B.backfillTrials(now)]);
      for (const b of [old, left]) {
        expect((await billing(b.boardId))?.trialEndsAt?.getTime()).toBe(now.getTime() + 14 * day);
        expect((await board(b.boardId))?.plan).toBe("paid");
        const mail = await trialMail(b.boardId);
        expect(mail.map((m) => m.to)).toEqual([b.email]);
        expect(mail[0].subject).toBe("Harbor has 14 days of Ductmap Pro, free");
      }
      expect((await billing(left.boardId))?.stripeCustomerId).toBe(left.customer);

      expect((await billing(fresh.boardId))?.trialEndsAt).toEqual(freshEnds);
      expect((await board(ended.boardId))?.plan).toBe("free");
      expect((await billing(ended.boardId))?.trialEndsAt?.getTime()).toBeLessThan(now.getTime());
      expect((await billing(comped.boardId))?.trialEndsAt).toBeNull();
      expect((await board(comped.boardId))?.plan).toBe("paid");
      expect((await billing(subbed.boardId))?.trialEndsAt).toBeNull();
      expect((await board(subbed.boardId))?.plan).toBe("paid");
      for (const b of [fresh, ended, comped, subbed]) expect(await trialMail(b.boardId)).toHaveLength(0);

      // Done once: later runs find nothing, and the trial runs out like any other.
      expect(await B.backfillTrials(new Date(now.getTime() + day))).toBe(0);
      expect(await trialMail(old.boardId)).toHaveLength(1);
      await B.trialJobs(new Date(now.getTime() + 15 * day));
      expect((await board(old.boardId))?.plan).toBe("free");
      expect(await B.backfillTrials(new Date(now.getTime() + 15 * day))).toBe(0);
    });

    it("does nothing while billing is off, or self-hosted", async () => {
      await drain();
      const old = await before();
      delete process.env.STRIPE_SECRET_KEY;
      try {
        expect(await B.backfillTrials()).toBe(0);
      } finally {
        process.env.STRIPE_SECRET_KEY = "sk_test_fake";
      }
      process.env.DUCTMAP_MODE = "self";
      try {
        expect(await B.backfillTrials()).toBe(0);
      } finally {
        process.env.DUCTMAP_MODE = "cloud";
      }
      expect(await billing(old.boardId)).toBeUndefined();
      expect(await trialMail(old.boardId)).toHaveLength(0);
      await drain();
    });

    it("skips a board deleted while it waited for the board's lock", async () => {
      await drain();
      const old = await before();
      const release = await holdLock(old.boardId);
      const error = quiet();
      const run = B.backfillTrials();
      await until(waitingOnLock);
      await release(async () => {
        await db.delete(schema.boards).where(eq(schema.boards.id, old.boardId));
      });
      expect(await run).toBe(0);
      expect(error).not.toHaveBeenCalled();
      error.mockRestore();
      expect(await billing(old.boardId)).toBeUndefined();
      expect(await db.query.outbox.findMany({ where: (o, { eq }) => eq(o.to, old.email) })).toHaveLength(0);
    });

    it("takes a bounded batch a run, oldest first, and starts nothing once its time is up", async () => {
      await drain();
      const made = await db
        .insert(schema.boards)
        .values(
          Array.from({ length: B.BACKFILL_BATCH + 1 }, (_, i) => ({ slug: unique(), name: "Old", plan: "free" as const, createdAt: new Date(Date.now() - (200 - i) * 1000) })),
        )
        .returning({ id: schema.boards.id });
      expect(await B.backfillTrials(new Date(), Date.now())).toBe(0);
      expect(await B.backfillTrials()).toBe(B.BACKFILL_BATCH);
      const rows = await db.query.boardBilling.findMany({ where: (b, { inArray }) => inArray(b.boardId, made.map((m) => m.id)) });
      expect(rows).toHaveLength(B.BACKFILL_BATCH);
      expect(rows.map((r) => r.boardId)).not.toContain(made.at(-1)!.id);
      expect(await B.backfillTrials()).toBe(1);
      expect(await B.backfillTrials()).toBe(0);
    });
  });

  describe("checkout", () => {
    it("refuses a comped board, or one that already pays, before calling Stripe", async () => {
      const comped = await signUp();
      await db.update(schema.boardBilling).set({ comped: true }).where(eq(schema.boardBilling.boardId, comped.boardId));
      await expect(B.checkoutUrl({ id: comped.boardId, name: "x" }, "a@example.com", "yearly", null)).rejects.toThrow(/for free/);
      const paying = await signUp();
      await created(ours(paying));
      await expect(B.checkoutUrl({ id: paying.boardId, name: "x" }, "a@example.com", "yearly", null)).rejects.toThrow(/already on Pro/);
      expect(fake.log).toEqual([]);
    });

    it("makes one customer, expires this deployment's and unnamed open checkouts, and stamps the session", async () => {
      const b = await signUp();
      const first = await B.checkoutUrl({ id: b.boardId, name: "Harbor" }, "a@example.com", "monthly", null);
      const customer = (await billing(b.boardId))!.stripeCustomerId!;
      const [mine] = [...fake.sessions.values()];
      expect(first).toBe(`https://checkout.stripe.test/${mine.id}`);
      const unnamed = fake.openCheckout(customer);
      const theirs = fake.openCheckout(customer, "staging.example.com");
      process.env.STRIPE_MANAGED_PAYMENTS = "true";
      await B.checkoutUrl({ id: b.boardId, name: "Harbor" }, "a@example.com", "yearly", null);
      delete process.env.STRIPE_MANAGED_PAYMENTS;
      expect((await billing(b.boardId))!.stripeCustomerId).toBe(customer);
      expect(fake.log.filter((x) => x.startsWith("expire")).sort()).toEqual([`expire ${mine.id}`, `expire ${unnamed}`].sort());
      expect(fake.sessions.get(theirs)!.status).toBe("open");
      const last = [...fake.sessions.values()].at(-1)!.params as Record<string, unknown>;
      expect(last).toMatchObject({
        mode: "subscription",
        customer,
        client_reference_id: b.boardId,
        line_items: [{ price: "price_paid_yearly", quantity: 1 }],
        metadata: { board_id: b.boardId, ductmap_instance: B.instanceTag() },
        subscription_data: { metadata: { board_id: b.boardId, ductmap_instance: B.instanceTag() } },
        managed_payments: { enabled: true },
        success_url: expect.stringMatching(/\/api\/stripe\/return\?session_id=\{CHECKOUT_SESSION_ID\}$/),
      });
      expect(last).not.toHaveProperty("subscription_data.trial_end");
    });

    it("defers the first payment exactly when Settings said it would, and asks for a reload when that changed", async () => {
      const b = await signUp(0);
      const view = await B.billingView({ id: b.boardId, plan: "paid" });
      expect(view.firstPaymentOn).toBe((await billing(b.boardId))!.trialEndsAt!.toISOString());
      await expect(B.checkoutUrl({ id: b.boardId, name: "x" }, "a@example.com", "yearly", null)).rejects.toThrow(/Reload/);
      await B.checkoutUrl({ id: b.boardId, name: "x" }, "a@example.com", "yearly", view.firstPaymentOn);
      const params = [...fake.sessions.values()].at(-1)!.params as { subscription_data: { trial_end: number } };
      expect(params.subscription_data.trial_end).toBe(Math.floor(new Date(view.firstPaymentOn!).getTime() / 1000));
      // Twelve days in, two are left: the first payment is now, and an old page saying otherwise gets a reload.
      const later = new Date(Date.now() + 12 * day);
      expect((await B.billingView({ id: b.boardId, plan: "paid" }, later)).firstPaymentOn).toBeNull();
      await expect(B.checkoutUrl({ id: b.boardId, name: "x" }, "a@example.com", "yearly", view.firstPaymentOn, later)).rejects.toThrow(/Reload/);
    });

    it("applies a checkout on the way back only for its board, and says done only when the board pays through it", async () => {
      const b = await signUp();
      const other = await signUp();
      const s = ours(b);
      expect(await B.applyCheckout(b.boardId, { client_reference_id: other.boardId, status: "complete", subscription: s.id })).toBe("other");
      expect(await B.applyCheckout(b.boardId, { client_reference_id: b.boardId, status: "open", subscription: null })).toBe("pending");
      const waiting = ours(b, { status: "incomplete" });
      expect(await B.applyCheckout(b.boardId, { client_reference_id: b.boardId, status: "complete", subscription: waiting.id })).toBe("pending");
      fake.update(waiting.id, { status: "active" });
      expect(await B.applyCheckout(b.boardId, { client_reference_id: b.boardId, status: "complete", subscription: waiting.id })).toBe("done");
      // Stripe not answering: pending, and the webhook finishes it.
      fake.fail("subscriptions.retrieve", errors.connection());
      expect(await B.applyCheckout(b.boardId, { client_reference_id: b.boardId, status: "complete", subscription: s.id })).toBe("pending");
    });
  });

  it("counts an open checkout that closed before it could be expired as done, and fails on one still open", async () => {
    const b = await signUp();
    await B.checkoutUrl({ id: b.boardId, name: "x" }, "a@example.com", "yearly", null);
    const [cs] = [...fake.sessions.values()];
    const hold = fake.hold("checkout.sessions.expire");
    const again = B.checkoutUrl({ id: b.boardId, name: "x" }, "a@example.com", "yearly", null);
    await until(hold.reached);
    cs.status = "complete";
    hold.release();
    expect(await again).toMatch(/^https:/);
    fake.fail("checkout.sessions.expire", errors.invalid("No."));
    await expect(B.checkoutUrl({ id: b.boardId, name: "x" }, "a@example.com", "yearly", null)).rejects.toThrow("No.");
  });

  describe("webhook", () => {
    it("stores the subscription as Stripe has it now, so a late event can't undo a cancellation", async () => {
      const b = await signUp();
      await B.trialJobs();
      expect((await board(b.boardId))?.plan).toBe("free");
      const s = ours(b, { lookup: "paid_monthly" });
      await B.handleEvent(event("checkout.session.completed", { mode: "subscription", subscription: s.id }));
      expect(await billing(b.boardId)).toMatchObject({ stripeSubscriptionId: s.id, stripeCustomerId: b.customer, status: "active", price: "paid_monthly" });
      expect((await board(b.boardId))?.plan).toBe("paid");

      fake.update(s.id, { status: "canceled" });
      await B.handleEvent(event("customer.subscription.updated", { ...s, status: "active" }));
      expect((await billing(b.boardId))?.status).toBe("canceled");
      expect((await board(b.boardId))?.plan).toBe("free");
    });

    it("finds the board by its customer, reads the plan from the price's metadata, and stamps past due once", async () => {
      const b = await signUp();
      const s = fake.subscription({ customer: b.customer, priceMeta: { ductmap: "founding_monthly" }, lookup: "renamed_price" });
      await db.update(schema.boardBilling).set({ stripeCustomerId: b.customer }).where(eq(schema.boardBilling.boardId, b.boardId));
      await created(s);
      expect(await billing(b.boardId)).toMatchObject({ stripeSubscriptionId: s.id, price: "founding_monthly" });

      fake.update(s.id, { status: "past_due" });
      const t1 = new Date();
      await B.handleEvent(event("invoice.payment_failed", { parent: { subscription_details: { subscription: s.id } } }), t1);
      await B.handleEvent(event("customer.subscription.updated", s), new Date(t1.getTime() + day));
      expect((await billing(b.boardId))?.pastDueSince?.getTime()).toBe(t1.getTime());
      // The grace runs from that stamp: 14 days on, the board is on Free even though Stripe still says past due.
      await B.trialJobs(new Date(t1.getTime() + 14 * day + 1000));
      expect((await board(b.boardId))?.plan).toBe("free");
    });

    it("keeps a comped board on Pro whatever its subscription does, and ignores subscriptions no board here has", async () => {
      const b = await signUp();
      await db.update(schema.boardBilling).set({ comped: true }).where(eq(schema.boardBilling.boardId, b.boardId));
      const s = ours(b, { status: "canceled" });
      await created(s);
      expect((await board(b.boardId))?.plan).toBe("paid");
      const stray = fake.subscription({ metadata: { board_id: "22222222-2222-4222-8222-222222222222", ductmap_instance: B.instanceTag() } });
      await created(stray);
      expect(fake.log).toEqual([]);
    });

    it("cancels a second paying checkout and refunds its payment once, however often and in whatever order the events come", async () => {
      const b = await signUp();
      const first = ours(b);
      const second = ours(b);
      const inv = fake.invoice(second.id);
      // All at once: the board's lock serializes them, and only the first is stored.
      await Promise.all([
        created(first),
        created(second),
        invoicePaid(inv),
        created(second),
        B.handleEvent(event("checkout.session.completed", { mode: "subscription", subscription: second.id })),
      ]);
      expect((await billing(b.boardId))?.stripeSubscriptionId).toBe(first.id);
      expect(fake.status(second.id)).toBe("canceled");
      expect(fake.log.filter((x) => x.startsWith("refund"))).toEqual([`refund ${inv.intent}`]);
      expect(fake.status(first.id)).toBe("active");
    });

    it("queues a burst of events for one board without each holding a database connection", async () => {
      const b = await signUp();
      const s = ours(b);
      const release = await holdLock(b.boardId);
      const burst = Promise.all(Array.from({ length: 12 }, () => created(s)));
      await until(waitingOnLock);
      await new Promise((r) => setTimeout(r, 100));
      expect(await waiters()).toBe(1);
      await release();
      await burst;
      expect((await billing(b.boardId))?.status).toBe("active");
    });

    it("fetches again when another process stored something newer while this one waited for the lock", async () => {
      const b = await signUp();
      const s = ours(b);
      await created(s);
      const release = await holdLock(b.boardId);
      const late = created(s); // fetched as active, then waits
      await until(waitingOnLock);
      fake.update(s.id, { status: "canceled" });
      await release(async () => {
        await db.update(schema.boardBilling).set({ status: "canceled" }).where(eq(schema.boardBilling.boardId, b.boardId));
      });
      await late;
      expect((await billing(b.boardId))?.status).toBe("canceled");
      expect((await board(b.boardId))?.plan).toBe("free");
    });

    it("lets the older of two simultaneous checkouts win even when the newer one is stored first, and never loses the refund", async () => {
      const b = await signUp();
      const older = ours(b);
      const newer = ours(b);
      const inv = fake.invoice(newer.id);
      await created(newer);
      // The swap is stored, then closing the newer one fails: a retry of the older one's event has nothing left to swap.
      fake.fail("subscriptions.cancel", errors.server());
      await expect(created(older)).rejects.toThrow(/unknown error/);
      expect((await billing(b.boardId))?.stripeSubscriptionId).toBe(older.id);
      await created(older);
      expect(fake.status(newer.id)).toBe("active");
      await B.sweepClosures(inSix());
      expect(fake.status(newer.id)).toBe("canceled");
      expect(refunds()).toEqual([`refund ${inv.intent}`]);
      expect((await closure(newer.id))?.doneAt).toBeTruthy();
    });

    it("keeps a duplicate a duplicate after the stored one stopped paying, and refunds every payment on it", async () => {
      const b = await signUp();
      const first = ours(b);
      await created(first);
      const dup = ours(b);
      const one = fake.invoice(dup.id);
      const two = fake.invoice(dup.id);
      fake.fail("subscriptions.cancel", errors.connection());
      await expect(created(dup)).rejects.toThrow(/connection/);
      fake.update(first.id, { status: "canceled" });
      await created(first);
      await created(dup); // the closure is finished, not adopted
      expect((await billing(b.boardId))?.stripeSubscriptionId).toBe(first.id);
      expect((await board(b.boardId))?.plan).toBe("free");
      expect(refunds().sort()).toEqual([`refund ${one.intent}`, `refund ${two.intent}`].sort());
      // One that settles later is refunded too.
      const three = fake.invoice(dup.id);
      await invoicePaid(three);
      expect(refunds()).toContain(`refund ${three.intent}`);
    });

    it("finishes a refund Stripe couldn't do at first, also when it repeats its 500 under the key for a day", async () => {
      const b = await signUp();
      await created(ours(b));
      const dup = ours(b);
      const inv = fake.invoice(dup.id);
      fake.fail("refunds.create", errors.conflict());
      await expect(created(dup)).rejects.toThrow(/in-progress/);
      expect(fake.status(dup.id)).toBe("canceled");
      // A request still running under the key is one to try again, not a refusal to alert on.
      expect(await alerts(dup.id)).toEqual([]);
      expect((await closure(dup.id))?.doneAt).toBeNull();
      fake.fail("refunds.create", errors.server());
      await expect(created(dup)).rejects.toThrow(/unknown error/);
      const error = quiet();
      await B.sweepClosures(inSix());
      error.mockRestore();
      expect(refunds()).toEqual([]);
      expect(await closure(dup.id)).toMatchObject({ doneAt: null, lastError: expect.stringMatching(/unknown error/) });
      fake.forgetKeys();
      await B.sweepClosures(new Date(Date.now() + day));
      expect(refunds()).toEqual([`refund ${inv.intent}`]);
      expect((await closure(dup.id))?.doneAt).toBeTruthy();
    });

    it("keeps a closure pending when another process asked for more while it was being carried out", async () => {
      const b = await signUp();
      await created(ours(b));
      const dup = ours(b);
      fake.invoice(dup.id);
      const hold = fake.hold("refunds.create");
      const closing = created(dup);
      await until(hold.reached);
      const c = schema.billingClosures;
      await db
        .update(c)
        .set({ version: sql`${c.version} + 1` })
        .where(eq(c.subscriptionId, dup.id));
      hold.release();
      await closing;
      expect((await closure(dup.id))?.doneAt).toBeNull();
      await B.sweepClosures(inSix());
      expect((await closure(dup.id))?.doneAt).toBeTruthy();
    });

    it("keeps a closure pending and alerts once a day when Stripe refuses the key, voiding too, and finishes once it works", async () => {
      const b = await signUp();
      await created(ours(b));
      const dup = ours(b);
      const open = fake.invoice(dup.id, { status: "open" });
      const refused = () => db.query.billingAlerts.findMany({ where: (a, { eq }) => eq(a.key, `stripe_refused:${new Date().toISOString().slice(0, 10)}`) });
      const error = quiet();
      fake.fail("subscriptions.cancel", errors.auth());
      await expect(created(dup)).rejects.toThrow(/API Key/);
      expect((await closure(dup.id))?.doneAt).toBeNull();
      // Voiding: the key refused there surfaces too, and isn't taken for an invoice Stripe won't void.
      fake.fail("invoices.voidInvoice", errors.permission());
      await B.sweepClosures(inSix());
      expect(fake.status(dup.id)).toBe("canceled");
      expect(fake.invoiceStatus(open.id)).toBe("open");
      expect(await closure(dup.id)).toMatchObject({ doneAt: null, lastError: expect.stringMatching(/permissions/) });
      expect(await refused()).toHaveLength(1);
      await B.sweepClosures(new Date(Date.now() + 12 * 60_000));
      error.mockRestore();
      expect(fake.invoiceStatus(open.id)).toBe("void");
      expect((await closure(dup.id))?.doneAt).toBeTruthy();
      expect(await alerts(dup.id)).toEqual([]);
    });

    it("raises an alert for each round of a closure Stripe refuses for good, not only the first", async () => {
      const b = await signUp();
      await created(ours(b));
      const dup = ours(b);
      const error = quiet();
      fake.fail("subscriptions.cancel", errors.invalid("This subscription can't be cancelled."));
      await created(dup);
      expect((await closure(dup.id))?.doneAt).toBeTruthy();
      // A payment comes on it: a new round, refused again.
      fake.fail("subscriptions.cancel", errors.invalid("This subscription can't be cancelled."));
      await invoicePaid(fake.invoice(dup.id));
      error.mockRestore();
      expect((await alerts(dup.id)).map((a) => a.key).sort()).toEqual([`close_failed:${dup.id}:1`, `close_failed:${dup.id}:2`]);
    });

    it("stores an alert and its email together, or neither", async () => {
      const key = `test:${unique()}`;
      // The detail is only in the email, and Postgres refuses a NUL byte in it.
      await expect(B.alert({ key, reason: "test" }, "bad\u0000detail")).rejects.toThrow();
      const stored = () => db.query.billingAlerts.findMany({ where: (a, { eq }) => eq(a.key, key) });
      expect(await stored()).toEqual([]);
      const error = quiet();
      await B.alert({ key, reason: "test" }, "x");
      error.mockRestore();
      expect(await stored()).toHaveLength(1);
    });

    it("cancels an older checkout's unfinished subscription, so it can't take over later", async () => {
      const b = await signUp();
      const older = ours(b, { status: "incomplete" });
      const newer = ours(b);
      await created(newer);
      await created(older);
      expect(fake.status(older.id)).toBe("incomplete_expired");
      expect((await billing(b.boardId))?.stripeSubscriptionId).toBe(newer.id);
      expect(refunds()).toEqual([]);
    });

    it("counts a payment refunded already as done, and raises one alert for a refund Stripe refuses", async () => {
      const b = await signUp();
      await created(ours(b));
      const done = ours(b);
      const a = fake.invoice(done.id);
      fake.refunded.add(a.intent); // refunded by hand, under another key
      await created(done);
      expect(fake.status(done.id)).toBe("canceled");

      const disputed = ours(b);
      const d = fake.invoice(disputed.id);
      fake.disputed.add(d.intent);
      const error = vi.spyOn(console, "error").mockImplementation(() => {});
      await created(disputed);
      await created(disputed);
      error.mockRestore();
      const [alert, ...more] = await alerts(disputed.id);
      expect(more).toEqual([]);
      expect(alert).toMatchObject({ reason: "refund_failed", boardId: b.boardId, invoiceId: d.id, amount: 9000, currency: "usd" });
      const mail = await db.query.outbox.findMany({ where: (o, { eq }) => eq(o.kind, "billing_alert") });
      expect(mail.filter((m) => m.text.includes(d.intent)).map((m) => m.to)).toEqual(["ops@example.com"]);
      expect(await alerts(done.id)).toEqual([]);
    });

    it("supersedes a stored subscription past its grace: cancelled and voided, never refunded, and a late event changes nothing", async () => {
      const b = await signUp();
      const old = ours(b);
      const t0 = new Date();
      await created(old);
      fake.update(old.id, { status: "past_due" });
      const due = fake.invoice(old.id, { status: "open" });
      await created(old);
      const t15 = new Date(t0.getTime() + 15 * day);
      await B.trialJobs(t15);
      expect((await board(b.boardId))?.plan).toBe("free");

      const fresh = ours(b);
      await B.handleEvent(event("customer.subscription.created", fresh), t15);
      expect((await billing(b.boardId))?.stripeSubscriptionId).toBe(fresh.id);
      expect((await board(b.boardId))?.plan).toBe("paid");
      expect(fake.status(old.id)).toBe("canceled");
      expect(fake.invoiceStatus(due.id)).toBe("void");
      // Its late events change nothing, and a payment that still got through is an alert, not a refund.
      const late = fake.invoice(old.id, { paidAt: Math.floor(t15.getTime() / 1000) });
      fake.log.length = 0;
      const error = quiet();
      await B.handleEvent(event("invoice.paid", late), t15);
      await B.handleEvent(event("customer.subscription.deleted", old), t15);
      error.mockRestore();
      expect(fake.log).toEqual([]);
      expect((await alerts(old.id)).map((a) => [a.reason, a.invoiceId])).toEqual([["paid_after_supersede", late.id]]);
      expect((await billing(b.boardId))?.stripeSubscriptionId).toBe(fresh.id);
    });

    it("tries a superseded one's void again when Stripe was down, and gives up on one Stripe refuses", async () => {
      const b = await signUp();
      const old = ours(b, { status: "unpaid" });
      await created(old);
      const down = fake.invoice(old.id, { status: "open" });
      fake.fail("invoices.voidInvoice", errors.connection());
      await expect(created(ours(b))).rejects.toThrow(/connection/);
      expect(fake.status(old.id)).toBe("canceled");
      fake.unvoidable.add(down.id);
      const error = quiet();
      await B.sweepClosures(inSix());
      error.mockRestore();
      expect((await closure(old.id))?.doneAt).toBeTruthy();
      expect((await board(b.boardId))?.plan).toBe("paid");
    });

    it("accepts earlier instance names from DUCTMAP_INSTANCE, and stamps the first", async () => {
      process.env.DUCTMAP_INSTANCE = "ductmap.com, old.example.com";
      try {
        expect(B.instanceTag()).toBe("ductmap.com");
        const b = await signUp();
        await created(ours(b));
        const dup = fake.subscription({ customer: b.customer, metadata: { board_id: b.boardId, ductmap_instance: "old.example.com" } });
        await created(dup);
        expect(fake.status(dup.id)).toBe("canceled");
      } finally {
        delete process.env.DUCTMAP_INSTANCE;
      }
    });
  });

  describe("money on a closed subscription", () => {
    it("voids a duplicate's open invoices, refunds a payment made by a charge alone, and alerts on one recorded by hand", async () => {
      const b = await signUp();
      await created(ours(b));
      const dup = ours(b);
      const open = fake.invoice(dup.id, { status: "open" });
      const byCharge = fake.invoice(dup.id, { method: "charge" });
      const byHand = fake.invoice(dup.id, { method: "record" });
      const error = quiet();
      await created(dup);
      error.mockRestore();
      expect(fake.status(dup.id)).toBe("canceled");
      expect(fake.invoiceStatus(open.id)).toBe("void");
      expect(refunds()).toEqual([`refund ${byCharge.charge}`]);
      // Stamped as this deployment's, so another one's refund.failed handler passes over it.
      const [made] = (await fake.client.refunds.list({ charge: byCharge.charge! })).data;
      expect(made.metadata).toEqual({ ductmap: "refund", ductmap_instance: B.instanceTag() });
      expect((await alerts(dup.id)).map((a) => [a.reason, a.invoiceId])).toEqual([["refund_failed", byHand.id]]);
      expect((await closure(dup.id))?.doneAt).toBeTruthy();
    });

    it("alerts on a refund that comes back failed or waiting on the customer, and on one of ours that fails later", async () => {
      const b = await signUp();
      await created(ours(b));
      const dup = ours(b);
      const waits = fake.invoice(dup.id);
      const fine = fake.invoice(dup.id);
      fake.refundStatus.set(waits.intent, "requires_action");
      const error = quiet();
      await created(dup);
      expect((await alerts(dup.id)).map((a) => [a.reason, a.invoiceId])).toEqual([["refund_failed", waits.id]]);
      // Stripe took the other one, and it failed later.
      const failedLater = (metadata: Record<string, string>, payment_intent: string) =>
        B.handleEvent(
          event("refund.failed", { id: `re_${unique()}`, object: "refund", payment_intent, charge: null, amount: 9000, currency: "usd", metadata, failure_reason: "lost_or_stolen_card" }),
        );
      await failedLater({ ductmap: "refund" }, fine.intent);
      await failedLater({ ductmap: "refund" }, fine.intent);
      // Another deployment's isn't billing's to watch. One someone made by hand on a board's payment is an alert of its own.
      await failedLater({ ductmap: "refund", ductmap_instance: "staging.example.com" }, fake.invoice(dup.id).intent);
      const byHand = fake.invoice(dup.id);
      await failedLater({}, byHand.intent);
      // Not finding the payment for now is tried again, not alerted on without it.
      const third = fake.invoice(dup.id);
      fake.fail("invoicePayments.list", errors.server());
      await expect(failedLater({ ductmap: "refund" }, third.intent)).rejects.toThrow(/unknown error/);
      await failedLater({ ductmap: "refund" }, third.intent);
      error.mockRestore();
      expect((await alerts(dup.id)).map((a) => a.invoiceId).sort()).toEqual([waits.id, fine.id, byHand.id, third.id].sort());
    });

    it("alerts on a payment on a superseded one that Stripe stamps a little before the decision", async () => {
      const b = await signUp();
      const old = ours(b, { status: "unpaid" });
      await created(old);
      const t = new Date();
      await B.handleEvent(event("customer.subscription.created", ours(b)), t);
      const second = (ms: number) => Math.floor((t.getTime() + ms) / 1000);
      const skewed = fake.invoice(old.id, { paidAt: second(-5 * 60_000) });
      const history = fake.invoice(old.id, { paidAt: second(-3 * 3600_000) });
      const error = quiet();
      await invoicePaid(skewed);
      await invoicePaid(history);
      error.mockRestore();
      expect((await alerts(old.id)).map((a) => [a.reason, a.invoiceId])).toEqual([["paid_after_supersede", skewed.id]]);
      expect(refunds()).toEqual([]);
    });

    it("doesn't close a subscription another deployment made, even when a copy of the database says to", async () => {
      const b = await signUp();
      await created(ours(b));
      const theirs = fake.subscription({ customer: b.customer, metadata: { board_id: b.boardId, ductmap_instance: "staging.example.com" } });
      const hand = fake.subscription({ customer: b.customer });
      fake.invoice(theirs.id);
      fake.invoice(hand.id);
      // As a restored copy elsewhere might have them: down as duplicates of this board.
      for (const sub of [theirs, hand]) {
        await db.insert(schema.billingClosures).values({ subscriptionId: sub.id, boardId: b.boardId, kind: "duplicate", since: new Date(0) });
        await B.settleClosure(sub.id);
        expect((await closure(sub.id))?.doneAt).toBeTruthy();
      }
      expect(fake.status(theirs.id)).toBe("active");
      expect(fake.status(hand.id)).toBe("active");
      expect(refunds()).toEqual([]);
    });
  });

  describe("disputes and fraud warnings", () => {
    const disputeOf = (inv: { charge: string | null; intent: string }, over: Record<string, unknown> = {}) => ({
      id: `dp_${unique()}`,
      object: "dispute",
      charge: inv.charge,
      payment_intent: inv.intent,
      amount: 9000,
      currency: "usd",
      reason: "fraudulent",
      status: "needs_response",
      ...over,
    });
    const mail = async (text: string) => (await db.query.outbox.findMany({ where: (o, { eq }) => eq(o.kind, "billing_alert") })).filter((m) => m.text.includes(text));

    it("cancels a disputed subscription at once without a refund, moves the board to Free, and alerts on the dispute and how it ends", async () => {
      const b = await signUp();
      const s = ours(b);
      await created(s);
      const inv = fake.invoice(s.id);
      const d = disputeOf(inv);
      const error = quiet();
      await B.handleEvent(event("charge.dispute.created", d));
      await B.handleEvent(event("charge.dispute.created", d));
      expect(fake.status(s.id)).toBe("canceled");
      expect(await billing(b.boardId)).toMatchObject({ stripeSubscriptionId: s.id, status: "canceled" });
      expect((await board(b.boardId))?.plan).toBe("free");
      expect(refunds()).toEqual([]);
      await B.handleEvent(event("charge.dispute.closed", { ...d, status: "lost" }));
      error.mockRestore();
      expect((await alerts(s.id)).map((a) => [a.reason, a.boardId, a.invoiceId, a.amount])).toEqual([
        ["dispute", b.boardId, inv.id, 9000],
        ["dispute_closed", b.boardId, inv.id, 9000],
      ]);
      expect((await mail(d.id)).map((m) => m.to)).toEqual(["ops@example.com", "ops@example.com"]);
      expect(await mail("closed: lost")).toHaveLength(1);
    });

    it("finds the payment by its charge too, and only logs a dispute on a payment that isn't a board's here", async () => {
      const b = await signUp();
      const s = ours(b);
      await created(s);
      const inv = fake.invoice(s.id);
      const stray = fake.subscription({ metadata: {} });
      const strayInv = fake.invoice(stray.id);
      const error = quiet();
      await B.handleEvent(event("charge.dispute.created", disputeOf(inv, { payment_intent: null })));
      const other = disputeOf(strayInv, { payment_intent: null });
      await B.handleEvent(event("charge.dispute.created", other));
      error.mockRestore();
      expect(fake.status(s.id)).toBe("canceled");
      expect(fake.status(stray.id)).toBe("active");
      expect(await db.query.billingAlerts.findMany({ where: (a, { eq }) => eq(a.key, `dispute:${other.id}`) })).toEqual([]);
    });

    it("only alerts on an inquiry, and catches the board's row up when a dispute comes again after its cancel went through", async () => {
      const b = await signUp();
      const s = ours(b);
      await created(s);
      const inv = fake.invoice(s.id);
      const error = quiet();
      const inquiry = disputeOf(inv, { status: "warning_needs_response" });
      await B.handleEvent(event("charge.dispute.created", inquiry));
      expect(fake.status(s.id)).toBe("active");
      expect((await alerts(s.id)).map((a) => a.reason)).toEqual(["dispute"]);

      // The cancel goes through, but fetching it afterwards fails: the webhook fails and Stripe sends it again.
      const d = disputeOf(inv);
      const cancel = fake.client.subscriptions.cancel.bind(fake.client.subscriptions);
      const spy = vi.spyOn(fake.client.subscriptions, "cancel").mockImplementation(((...a: Parameters<typeof cancel>) =>
        cancel(...a).then((r) => (fake.fail("subscriptions.retrieve", errors.server()), r))) as never);
      await expect(B.handleEvent(event("charge.dispute.created", d))).rejects.toThrow(/unknown error/);
      spy.mockRestore();
      expect(fake.status(s.id)).toBe("canceled");
      expect((await board(b.boardId))?.plan).toBe("paid");
      await B.handleEvent(event("charge.dispute.created", d));
      error.mockRestore();
      expect(await billing(b.boardId)).toMatchObject({ stripeSubscriptionId: s.id, status: "canceled" });
      expect((await board(b.boardId))?.plan).toBe("free");
    });

    it("alerts on an early fraud warning, naming the board and the charge, and changes nothing", async () => {
      const b = await signUp();
      const s = ours(b);
      await created(s);
      const inv = fake.invoice(s.id);
      const w = { id: `issfr_${unique()}`, object: "radar.early_fraud_warning", charge: inv.charge, payment_intent: inv.intent, fraud_type: "made_with_stolen_card", actionable: true };
      const error = quiet();
      await B.handleEvent(event("radar.early_fraud_warning.created", w));
      await B.handleEvent(event("radar.early_fraud_warning.created", w));
      error.mockRestore();
      expect((await alerts(s.id)).map((a) => [a.reason, a.boardId, a.invoiceId])).toEqual([["fraud_warning", b.boardId, inv.id]]);
      expect((await mail(inv.charge!)).map((m) => m.text)).toEqual([expect.stringContaining(b.boardId)]);
      expect(fake.status(s.id)).toBe("active");
      expect(refunds()).toEqual([]);
    });

    it("ends a subscription whose latest payment was refunded in full outside Ductmap, and only alerts on part of one or an older one", async () => {
      const b = await signUp();
      const s = ours(b);
      await created(s);
      const inv = fake.invoice(s.id);
      const renewal = fake.invoice(s.id, { status: "open" });
      const c = await signUp();
      const t = ours(c);
      await created(t);
      const older = fake.invoice(t.id);
      const latest = fake.invoice(t.id);
      const error = quiet();
      await B.handleEvent(event("charge.refunded", fake.refundOutside(older.charge!)));
      await B.handleEvent(event("charge.refunded", fake.refundOutside(latest.charge!, 3000)));
      expect(fake.status(t.id)).toBe("active");
      expect((await board(c.boardId))?.plan).toBe("paid");
      expect((await alerts(t.id)).map((a) => [a.reason, a.invoiceId, a.amount]).sort()).toEqual(
        [
          ["refunded", older.id, 9000],
          ["refunded", latest.id, 3000],
        ].sort(),
      );

      const full = fake.refundOutside(inv.charge!);
      await B.handleEvent(event("charge.refunded", full));
      await B.handleEvent(event("charge.refunded", full));
      error.mockRestore();
      expect(fake.status(s.id)).toBe("canceled");
      expect(fake.invoiceStatus(renewal.id)).toBe("void");
      expect(await billing(b.boardId)).toMatchObject({ stripeSubscriptionId: s.id, status: "canceled" });
      expect((await board(b.boardId))?.plan).toBe("free");
      expect((await alerts(s.id)).map((a) => [a.reason, a.invoiceId, a.amount])).toEqual([["refunded", inv.id, 9000]]);
      expect(refunds()).toEqual([]);
    });

    it("passes over its own refunds, and refunds of payments that aren't this deployment's", async () => {
      const b = await signUp();
      await created(ours(b));
      const dup = ours(b);
      const inv = fake.invoice(dup.id);
      await created(dup);
      expect(refunds()).toEqual([`refund ${inv.intent}`]);
      const own = { id: inv.charge, object: "charge", amount: 9000, amount_refunded: 9000, refunded: true, payment_intent: inv.intent, currency: "usd" };
      const theirs = fake.subscription({ customer: b.customer, metadata: { board_id: b.boardId, ductmap_instance: "staging.example.com" } });
      const stray = fake.subscription({ metadata: {} });
      const error = quiet();
      await B.handleEvent(event("charge.refunded", own));
      await B.handleEvent(event("charge.refunded", fake.refundOutside(fake.invoice(theirs.id).charge!)));
      await B.handleEvent(event("charge.refunded", fake.refundOutside(fake.invoice(stray.id).charge!)));
      error.mockRestore();
      expect(await db.query.billingAlerts.findMany({ where: (a, { eq }) => eq(a.reason, "refunded") })).not.toContainEqual(
        expect.objectContaining({ boardId: b.boardId }),
      );
      expect(await alerts(stray.id)).toEqual([]);
      expect(fake.status(theirs.id)).toBe("active");
      expect(fake.status(stray.id)).toBe("active");
    });

    it("voids a disputed subscription's open invoices, on a retry too, and alerts on a payment after it ended", async () => {
      const b = await signUp();
      const s = ours(b);
      await created(s);
      const inv = fake.invoice(s.id);
      const renewal = fake.invoice(s.id, { status: "open" }); // a past-due renewal whose link still works
      const d = disputeOf(inv);
      const error = quiet();
      fake.fail("invoices.voidInvoice", errors.server());
      await expect(B.handleEvent(event("charge.dispute.created", d))).rejects.toThrow(/unknown error/);
      expect(fake.status(s.id)).toBe("canceled");
      expect(fake.invoiceStatus(renewal.id)).toBe("open");
      await B.handleEvent(event("charge.dispute.created", d));
      expect(fake.invoiceStatus(renewal.id)).toBe("void");
      expect((await board(b.boardId))?.plan).toBe("free");
      // One paid anyway after it ended (an invoice Stripe wouldn't void): money on a cancelled subscription.
      const late = fake.invoice(s.id);
      await invoicePaid(late);
      error.mockRestore();
      expect(await billing(b.boardId)).toMatchObject({ stripeSubscriptionId: s.id, status: "canceled" });
      expect((await alerts(s.id)).map((a) => [a.reason, a.invoiceId])).toEqual([
        ["dispute", inv.id],
        ["paid_after_cancel", late.id],
      ]);
    });

    it("treats an inquiry that escalates as a dispute, once, and a chargeback's funds_withdrawn as the same dispute", async () => {
      const b = await signUp();
      const s = ours(b);
      await created(s);
      const inv = fake.invoice(s.id);
      const renewal = fake.invoice(s.id, { status: "open" });
      const error = quiet();
      const inquiry = disputeOf(inv, { status: "warning_needs_response" });
      await B.handleEvent(event("charge.dispute.created", inquiry));
      expect(fake.status(s.id)).toBe("active");
      const escalated = { ...inquiry, status: "needs_response" };
      await B.handleEvent(event("charge.dispute.funds_withdrawn", escalated));
      await B.handleEvent(event("charge.dispute.funds_withdrawn", escalated));
      expect(fake.status(s.id)).toBe("canceled");
      expect(fake.invoiceStatus(renewal.id)).toBe("void");
      expect((await board(b.boardId))?.plan).toBe("free");
      expect((await alerts(s.id)).map((a) => a.key).sort()).toEqual([`dispute:${inquiry.id}`, `dispute:${inquiry.id}:inquiry`].sort());

      const c = await signUp();
      const t = ours(c);
      await created(t);
      const d = disputeOf(fake.invoice(t.id));
      await B.handleEvent(event("charge.dispute.created", d));
      await B.handleEvent(event("charge.dispute.funds_withdrawn", d));
      error.mockRestore();
      expect(fake.status(t.id)).toBe("canceled");
      expect((await alerts(t.id)).map((a) => a.key)).toEqual([`dispute:${d.id}`]);
    });

    it("counts what Stripe has as refunded now: a refund that failed before the retry ends nothing", async () => {
      const b = await signUp();
      const s = ours(b);
      await created(s);
      const inv = fake.invoice(s.id);
      const full = fake.refundOutside(inv.charge!);
      fake.failRefund(inv.charge!);
      const error = quiet();
      await B.handleEvent(event("charge.refunded", full));
      error.mockRestore();
      expect(fake.status(s.id)).toBe("active");
      expect((await board(b.boardId))?.plan).toBe("paid");
      expect(await alerts(s.id)).toEqual([]);
    });

    it("alerts without ending anything when Stripe counts a refund it doesn't list as done or under way", async () => {
      const b = await signUp();
      const s = ours(b);
      await created(s);
      const inv = fake.invoice(s.id);
      await B.handleEvent(event("charge.refunded", fake.hideRefund(inv.charge!)));
      expect(fake.status(s.id)).toBe("active");
      expect((await board(b.boardId))?.plan).toBe("paid");
      expect((await alerts(s.id)).map((a) => a.key)).toEqual([`refunded:${inv.charge}:unlisted`]);
    });

    it("tops a partial refund up to a full one, skips $0 invoices, ends a hand-made one too, and alerts when the subscription is gone", async () => {
      const b = await signUp();
      const s = ours(b);
      await created(s);
      const inv = fake.invoice(s.id);
      fake.invoice(s.id, { amount: 0 }); // a $0 invoice after it (a change of plan, say) isn't the latest payment
      const error = quiet();
      await B.handleEvent(event("charge.refunded", fake.refundOutside(inv.charge!, 3000)));
      expect(fake.status(s.id)).toBe("active");
      await B.handleEvent(event("charge.refunded", fake.refundOutside(inv.charge!, 6000)));
      expect(fake.status(s.id)).toBe("canceled");
      expect((await alerts(s.id)).map((a) => [a.reason, a.amount]).sort()).toEqual(
        [
          ["refunded", 3000],
          ["refunded", 9000],
        ].sort(),
      );

      // Made by hand in the Dashboard, and the board's own.
      const c = await signUp();
      await db.update(schema.boardBilling).set({ stripeCustomerId: c.customer }).where(eq(schema.boardBilling.boardId, c.boardId));
      const hand = fake.subscription({ customer: c.customer });
      await created(hand);
      expect((await billing(c.boardId))?.stripeSubscriptionId).toBe(hand.id);
      await B.handleEvent(event("charge.refunded", fake.refundOutside(fake.invoice(hand.id).charge!)));
      expect(fake.status(hand.id)).toBe("canceled");
      expect((await board(c.boardId))?.plan).toBe("free");

      // Its customer deleted in Stripe, subscriptions and all.
      const d = await signUp();
      const g = ours(d);
      await created(g);
      const gInv = fake.invoice(g.id);
      fake.remove(g.id);
      const e = event("charge.refunded", fake.refundOutside(gInv.charge!));
      await B.handleEvent(e);
      error.mockRestore();
      expect((await alerts(g.id)).map((a) => [a.reason, a.invoiceId])).toEqual([["refunded", gInv.id]]);
      expect(await db.query.billingAlerts.findMany({ where: (a, { eq }) => eq(a.key, `event_failed:${e.id}`) })).toEqual([]);
    });

    it("alerts when a refund made outside Ductmap fails or is cancelled on a board's payment, and only logs others", async () => {
      const b = await signUp();
      const s = ours(b);
      await created(s);
      const inv = fake.invoice(s.id);
      const second = fake.invoice(s.id);
      const stray = fake.subscription({ metadata: {} });
      const strayInv = fake.invoice(stray.id);
      const error = quiet();
      fake.refundOutside(inv.charge!, 3000);
      const failed = fake.failRefund(inv.charge!);
      await B.handleEvent(event("refund.failed", failed));
      await B.handleEvent(event("refund.updated", failed));
      fake.refundOutside(second.charge!, 3000);
      await B.handleEvent(event("refund.updated", fake.failRefund(second.charge!, "canceled")));
      // One that went through is nothing to tell.
      fake.refundOutside(second.charge!, 1000);
      const [fine] = (await fake.client.refunds.list({ charge: second.charge! })).data.filter((r) => r.status === "succeeded");
      await B.handleEvent(event("refund.updated", fine));
      fake.refundOutside(strayInv.charge!);
      await B.handleEvent(event("refund.failed", fake.failRefund(strayInv.charge!)));
      error.mockRestore();
      expect((await alerts(s.id)).map((a) => [a.reason, a.invoiceId]).sort()).toEqual(
        [
          ["refund_failed", inv.id],
          ["refund_failed", second.id],
        ].sort(),
      );
      expect(await alerts(stray.id)).toEqual([]);
      expect(fake.status(s.id)).toBe("active");
    });

    it("answers a refusal Stripe would repeat with an alert, not a retry, and retries one worth it", async () => {
      const b = await signUp();
      await created(ours(b));
      await deleteBoard(b.boardId);
      const late = ours(b); // a checkout left open: cancelled when its event comes
      const e = event("customer.subscription.created", late);
      const error = quiet();
      fake.fail("subscriptions.cancel", errors.invalid("This subscription can't be cancelled."));
      await B.handleEvent(e);
      expect(await db.query.billingAlerts.findMany({ where: (a, { eq }) => eq(a.key, `event_failed:${e.id}`) })).toHaveLength(1);
      fake.fail("subscriptions.cancel", errors.server());
      await expect(B.handleEvent(e)).rejects.toThrow(/unknown error/);
      fake.fail("subscriptions.cancel", errors.auth());
      await expect(B.handleEvent(e)).rejects.toThrow(/API Key/);
      await B.handleEvent(e);
      error.mockRestore();
      expect(fake.status(late.id)).toBe("canceled");
    });
  });

  describe("the repair job", () => {
    it("re-fetches a paying subscription whose period ended without news, and counts one Stripe no longer has as cancelled", async () => {
      const b = await signUp();
      const s = ours(b, { periodEnd: Math.floor(Date.now() / 1000) - 3 * 86400 });
      await created(s);
      const later = new Date(Date.now() + 2 * 3600_000);
      fake.update(s.id, {
        items: { data: [{ price: { lookup_key: "founding_yearly", metadata: {} }, current_period_end: Math.floor(Date.now() / 1000) + 30 * 86400 }] },
      } as never);
      await B.trialJobs(later);
      expect((await billing(b.boardId))?.currentPeriodEnd!.getTime()).toBeGreaterThan(Date.now());

      const gone = await signUp();
      const g = ours(gone, { periodEnd: Math.floor(Date.now() / 1000) - 3 * 86400 });
      await created(g);
      fake.remove(g.id);
      await B.trialJobs(later);
      expect((await billing(gone.boardId))?.status).toBe("canceled");
      expect((await board(gone.boardId))?.plan).toBe("free");
    });

    it("re-checks past-due ones twice a day, and moves a failed re-check to the back of the line with its grace stamped", async () => {
      const b = await signUp();
      const s = ours(b, { status: "past_due" });
      await created(s);
      await db
        .update(schema.boardBilling)
        .set({ pastDueSince: null, updatedAt: new Date(Date.now() - 13 * 3600_000) })
        .where(eq(schema.boardBilling.boardId, b.boardId));
      const error = vi.spyOn(console, "error").mockImplementation(() => {});
      for (let i = 0; i < 25; i++) fake.fail("subscriptions.retrieve", errors.server());
      const now = new Date();
      await B.trialJobs(now);
      error.mockRestore();
      const row = await billing(b.boardId);
      expect(row?.updatedAt.getTime()).toBe(now.getTime());
      expect(row?.pastDueSince?.getTime()).toBe(now.getTime());
    });

    it("stops at the first re-fetch Stripe refuses the key for, with its alert", async () => {
      for (let i = 0; i < 2; i++) {
        const b = await signUp();
        await created(ours(b, { periodEnd: Math.floor(Date.now() / 1000) - 3 * 86400 }));
      }
      const calls: string[] = [];
      const spy = vi.spyOn(fake.client.subscriptions, "retrieve").mockImplementation(((id: string) => (calls.push(id), Promise.reject(errors.auth()))) as never);
      const error = quiet();
      const later = new Date(Date.now() + 2 * 3600_000);
      await B.trialJobs(later);
      error.mockRestore();
      spy.mockRestore();
      expect(calls).toHaveLength(1);
      expect(await db.query.billingAlerts.findMany({ where: (a, { eq }) => eq(a.key, `stripe_refused:${later.toISOString().slice(0, 10)}`) })).toHaveLength(1);
    });
  });

  it("starts no re-fetch or closure once the background jobs' time is up", async () => {
    const b = await signUp();
    const s = ours(b, { periodEnd: Math.floor(Date.now() / 1000) - 3 * 86400 });
    await created(s);
    const stuck = `sub_${unique()}`;
    await db.insert(schema.billingClosures).values({ subscriptionId: stuck, boardId: b.boardId, kind: "superseded", since: new Date(0), armedAt: new Date(0) });
    const calls: string[] = [];
    const spy = vi.spyOn(fake.client.subscriptions, "retrieve").mockImplementation(((id: string) => (calls.push(id), Promise.reject(errors.server()))) as never);
    await B.trialJobs(new Date(Date.now() + 2 * 3600_000), Date.now());
    expect(await B.sweepClosures(inSix(), 0)).toBe(0);
    spy.mockRestore();
    expect(calls).toEqual([]);
    await db.delete(schema.billingClosures).where(eq(schema.billingClosures.subscriptionId, stuck));
  });

  describe("deleting a board", () => {
    it("expires checkouts, writes the live subscriptions down in the delete, and after it commits cancels and voids them, refunding nothing", async () => {
      const b = await signUp();
      const own = ours(b);
      await created(own);
      const stray = ours(b, { status: "unpaid" });
      const hand = fake.subscription({ customer: b.customer, status: "paused" });
      const theirs = fake.subscription({ customer: b.customer, metadata: { ductmap_instance: "staging.example.com" } });
      const openOwn = fake.invoice(own.id, { status: "open" });
      const openStray = fake.invoice(stray.id, { status: "open" });
      const openHand = fake.invoice(hand.id, { status: "open" });
      const paid = fake.invoice(own.id);
      fake.unvoidable.add(openHand.id);
      const mine = fake.openCheckout(b.customer, B.instanceTag());
      const other = fake.openCheckout(b.customer, "staging.example.com");
      fake.log.length = 0;
      const error = quiet();
      // In the transaction: only the checkout is expired, and the closures are written.
      const closing = await deleteTx(b.boardId);
      expect(fake.log).toEqual([`expire ${mine}`]);
      expect(closing.sort()).toEqual([own.id, stray.id, hand.id].sort());
      for (const id of closing) expect(await closure(id)).toMatchObject({ kind: "deleted", doneAt: null });
      // After it: cancelled and voided. Stripe is down for the first void, so that one is the sweep's.
      fake.fail("invoices.voidInvoice", errors.connection());
      await B.closeAfterDelete(closing);
      expect(fake.log.filter((x) => x.startsWith("cancel")).sort()).toEqual([`cancel ${own.id}`, `cancel ${stray.id}`, `cancel ${hand.id}`].sort());
      expect((await Promise.all(closing.map(closure))).filter((c) => !c?.doneAt)).toHaveLength(1);
      await B.sweepClosures(inSix());
      error.mockRestore();
      expect(fake.invoiceStatus(openOwn.id)).toBe("void");
      expect(fake.invoiceStatus(openStray.id)).toBe("void");
      // One Stripe refuses to void (a payment under way) is logged; if it's paid, that's an alert then.
      expect(fake.invoiceStatus(openHand.id)).toBe("open");
      for (const id of closing) expect((await closure(id))?.doneAt).toBeTruthy();
      expect(await alerts(hand.id)).toEqual([]);
      expect(fake.sessions.get(other)!.status).toBe("open");
      expect(fake.status(theirs.id)).toBe("active");
      expect(refunds()).toEqual([]);
      expect(fake.refunded.has(paid.intent)).toBe(false);
      expect(await board(b.boardId)).toBeUndefined();
      expect(await db.query.deletedBoards.findFirst({ where: (d, { eq }) => eq(d.boardId, b.boardId) })).toMatchObject({ stripeCustomerId: b.customer });
    });

    it("rolls back on a failure, Stripe's or a later step's, with every subscription as it was, and finishes on the next try", async () => {
      const b = await signUp();
      const own = ours(b);
      await created(own);
      const other = ours(b, { status: "unpaid" });
      const error = quiet();
      fake.fail("subscriptions.list", errors.connection());
      await expect(deleteBoard(b.boardId)).rejects.toThrow(/wasn’t deleted/);
      // Billing's part went through, then something after it in the transaction failed: its closures roll back too.
      await expect(
        deleteTx(b.boardId, async () => {
          throw new Error("A later step failed.");
        }),
      ).rejects.toThrow(/later step/);
      error.mockRestore();
      expect(fake.log.filter((x) => x.startsWith("cancel"))).toEqual([]);
      expect(fake.status(own.id)).toBe("active");
      expect(fake.status(other.id)).toBe("unpaid");
      expect(await closure(own.id)).toBeUndefined();
      expect(await closure(other.id)).toBeUndefined();
      expect((await board(b.boardId))?.plan).toBe("paid");
      expect((await billing(b.boardId))?.stripeSubscriptionId).toBe(own.id);
      expect(await db.query.deletedBoards.findFirst({ where: (d, { eq }) => eq(d.boardId, b.boardId) })).toBeUndefined();
      await deleteBoard(b.boardId);
      expect(fake.status(own.id)).toBe("canceled");
      expect(fake.status(other.id)).toBe("canceled");
    });

    it("gives Stripe a deadline for all of its calls together, and refuses the delete when it's past", async () => {
      const b = await signUp();
      await created(ours(b));
      const hold = fake.hold("checkout.sessions.list");
      const deleting = deleteTx(b.boardId, undefined, 100);
      await until(hold.reached);
      await new Promise((r) => setTimeout(r, 150));
      hold.release();
      const error = quiet();
      await expect(deleting).rejects.toThrow(/wasn’t deleted/);
      error.mockRestore();
      expect(await board(b.boardId)).toBeTruthy();
    });

    it("refuses while the customer has another paying subscription, ours or made by hand, and cancels nothing", async () => {
      const b = await signUp();
      const own = ours(b);
      await created(own);
      const settling = ours(b);
      await expect(deleteBoard(b.boardId)).rejects.toThrow(/still settling/);
      expect(fake.log.filter((x) => x.startsWith("cancel"))).toEqual([]);
      await created(settling); // its event comes: a duplicate, closed
      await deleteBoard(b.boardId);
      expect(fake.status(own.id)).toBe("canceled");

      const c = await signUp();
      await created(ours(c));
      fake.subscription({ customer: c.customer, status: "past_due" });
      await expect(deleteBoard(c.boardId)).rejects.toThrow(/still settling/);
      expect(await board(c.boardId)).toBeTruthy();
    });

    it("drops a subscription Stripe no longer has, and counts a cancel that timed out after Stripe did it as done", async () => {
      const b = await signUp();
      const own = ours(b);
      await created(own);
      const vanished = ours(b, { status: "unpaid" });
      const closing = await deleteTx(b.boardId);
      fake.remove(vanished.id);
      fake.fail("subscriptions.cancel", errors.connection(), { after: true });
      await B.closeAfterDelete(closing);
      expect(fake.log.filter((x) => x.startsWith("cancel"))).toEqual([`cancel ${own.id}`]);
      expect(fake.status(own.id)).toBe("canceled");
      expect((await closure(own.id))?.doneAt).toBeTruthy();
      expect((await closure(vanished.id))?.doneAt).toBeTruthy();
      expect(await alerts(vanished.id)).toEqual([]);
    });

    it("makes a webhook that arrives mid-delete wait for it, then see the board gone", async () => {
      const b = await signUp();
      const own = ours(b);
      await created(own);
      const hold = fake.hold("subscriptions.list");
      const deleting = deleteBoard(b.boardId);
      await until(hold.reached);
      const webhook = B.handleEvent(event("customer.subscription.updated", own));
      await until(waitingOnLock);
      hold.release();
      await deleting;
      await webhook;
      expect(fake.status(own.id)).toBe("canceled");
      expect(await board(b.boardId)).toBeUndefined();
      expect(await billing(b.boardId)).toBeUndefined();
    });

    it("asks to try again when the board's billing is busy", async () => {
      const b = await signUp();
      await created(ours(b));
      const release = await holdLock(b.boardId);
      await expect(deleteBoard(b.boardId)).rejects.toThrow(/busy with a payment/);
      await release();
      expect(await board(b.boardId)).toBeTruthy();
    }, 15_000);

    it("cancels what's still live afterwards, and raises an alert instead of refunding a payment made after the delete", async () => {
      const b = await signUp();
      const own = ours(b);
      await created(own);
      const before = fake.invoice(own.id, { paidAt: Math.floor(Date.now() / 1000) - 3600 });
      await deleteBoard(b.boardId);
      // A checkout left open, paid after the delete.
      const late = ours(b);
      const inv = fake.invoice(late.id, { paidAt: Math.floor(Date.now() / 1000) + 60 });
      const error = vi.spyOn(console, "error").mockImplementation(() => {});
      await created(late);
      await invoicePaid(inv);
      await invoicePaid(inv);
      await invoicePaid(before);
      error.mockRestore();
      expect(fake.status(late.id)).toBe("canceled");
      expect(fake.log.filter((x) => x.startsWith("refund"))).toEqual([]);
      expect((await alerts(late.id)).map((a) => [a.reason, a.invoiceId])).toEqual([["paid_after_delete", inv.id]]);
      expect(await alerts(own.id)).toEqual([]);
    });

    it("alerts on a payment in the same second as the delete, and before a cancel that fails", async () => {
      const b = await signUp();
      await created(ours(b));
      await deleteBoard(b.boardId);
      const [gone] = await db.select().from(schema.deletedBoards).where(eq(schema.deletedBoards.boardId, b.boardId));
      const late = ours(b);
      fake.freeze();
      const inv = fake.invoice(late.id, { paidAt: Math.floor(gone.deletedAt.getTime() / 1000) });
      fake.fail("subscriptions.cancel", errors.connection());
      const error = quiet();
      await expect(invoicePaid(inv)).rejects.toThrow(/connection/);
      expect((await alerts(late.id)).map((a) => a.invoiceId)).toEqual([inv.id]);
      await invoicePaid(inv);
      error.mockRestore();
      expect(fake.status(late.id)).toBe("canceled");
      expect(await alerts(late.id)).toHaveLength(1);
    });

    it("recognises a hand-made subscription of a deleted board by its customer", async () => {
      const b = await signUp();
      await created(ours(b));
      const hand = fake.subscription({ customer: b.customer, status: "unpaid" });
      await deleteBoard(b.boardId);
      const inv = fake.invoice(hand.id, { paidAt: Math.floor(Date.now() / 1000) + 60 });
      const error = quiet();
      await invoicePaid(inv);
      error.mockRestore();
      expect((await alerts(hand.id)).map((a) => [a.reason, a.boardId])).toEqual([["paid_after_delete", b.boardId]]);
      expect(refunds()).toEqual([]);
    });

    it("still finishes a duplicate's refund afterwards, but not for a payment made after the delete", async () => {
      const b = await signUp();
      await created(ours(b));
      const dup = ours(b);
      const before = fake.invoice(dup.id, { paidAt: dup.created + 1 });
      fake.fail("refunds.create", errors.connection());
      await expect(created(dup)).rejects.toThrow(/connection/);
      // Well after that payment, as far as Stripe's seconds go.
      await deleteBoard(b.boardId);
      await db
        .update(schema.deletedBoards)
        .set({ deletedAt: new Date((dup.created + 100) * 1000) })
        .where(eq(schema.deletedBoards.boardId, b.boardId));
      const after = fake.invoice(dup.id, { paidAt: dup.created + 200 });
      const error = quiet();
      await invoicePaid(after);
      error.mockRestore();
      await B.sweepClosures(inSix());
      expect(refunds()).toEqual([`refund ${before.intent}`]);
      expect((await alerts(dup.id)).map((a) => [a.reason, a.invoiceId])).toEqual([["paid_after_delete", after.id]]);
    });
  });

  describe("the daily check", () => {
    // Boards of other tests were seen long from now, so only this test's are due.
    beforeEach(async () => {
      const seen = { reconciledAt: new Date(Date.now() + 100 * day) };
      await db.update(schema.boardBilling).set(seen);
      await db.update(schema.deletedBoards).set(seen);
      await db.update(schema.billingClosures).set({ doneAt: new Date() });
    });
    const reasons = async (boardId: string) =>
      (await db.query.billingAlerts.findMany({ where: (a, { eq }) => eq(a.boardId, boardId) })).map((a) => a.reason).sort();

    it("finds nothing on a board that's in order, and looks at each board once a day", async () => {
      const b = await signUp();
      await created(ours(b));
      const row = await billing(b.boardId);
      expect(await R.reconcileBilling()).toBe(1);
      expect(await R.reconcileBilling()).toBe(0);
      expect(await R.reconcileBilling(new Date(Date.now() + day + 1000))).toBe(1);
      expect(await reasons(b.boardId)).toEqual([]);
      expect((await billing(b.boardId))?.updatedAt).toEqual(row?.updatedAt);
    });

    it("alerts once on several live subscriptions, not counting ones being closed, unfinished or another deployment's", async () => {
      const b = await signUp();
      await created(ours(b));
      ours(b, { status: "incomplete" });
      fake.subscription({ customer: b.customer, metadata: { ductmap_instance: "staging.example.com" } });
      const dup = ours(b);
      fake.fail("subscriptions.cancel", errors.connection());
      await expect(created(dup)).rejects.toThrow();
      await R.reconcileBilling();
      expect(await reasons(b.boardId)).toEqual([]);
      fake.subscription({ customer: b.customer });
      const error = quiet();
      await R.reconcileBilling(new Date(Date.now() + 2 * day));
      await R.reconcileBilling(new Date(Date.now() + 4 * day));
      error.mockRestore();
      // The closure that never finished shows up as overdue.
      expect(await reasons(b.boardId)).toEqual(["closure_overdue", "multiple_live"]);
    });

    it("finds a live subscription and a payment on a deleted board's customer, the payment once with the webhook's alert", async () => {
      const b = await signUp();
      await created(ours(b));
      await deleteBoard(b.boardId);
      const hand = fake.subscription({ customer: b.customer });
      const inv = fake.invoice(hand.id, { paidAt: Math.floor(Date.now() / 1000) + 60 });
      const theirs = fake.subscription({ customer: b.customer, metadata: { ductmap_instance: "staging.example.com" } });
      fake.invoice(theirs.id, { paidAt: Math.floor(Date.now() / 1000) + 60 });
      const error = quiet();
      await R.reconcileBilling();
      await invoicePaid(inv);
      await R.reconcileBilling(new Date(Date.now() + 2 * day));
      error.mockRestore();
      expect(await reasons(b.boardId)).toEqual(["live_after_delete", "paid_after_delete"]);
      // It only looks: nothing was cancelled or refunded.
      expect(fake.status(hand.id)).toBe("active");
      expect(refunds()).toEqual([]);
    });

    it("puts a row right when Stripe disagrees, and alerts when it still does a day later", async () => {
      const b = await signUp();
      const s = ours(b);
      await created(s);
      fake.update(s.id, { status: "canceled" });
      await R.reconcileBilling();
      expect(await billing(b.boardId)).toMatchObject({ status: "canceled", mismatchSince: null });
      expect(await reasons(b.boardId)).toEqual([]);

      await db.update(schema.boardBilling).set({ status: "active" }).where(eq(schema.boardBilling.boardId, b.boardId));
      const error = quiet();
      fake.fail("subscriptions.retrieve", errors.server()); // the re-fetch
      await R.reconcileBilling(new Date(Date.now() + 2 * day));
      expect((await billing(b.boardId))?.mismatchSince).toBeTruthy();
      await R.reconcileBilling(new Date(Date.now() + 4 * day));
      error.mockRestore();
      expect(await reasons(b.boardId)).toEqual(["status_mismatch"]);
      expect((await billing(b.boardId))?.status).toBe("canceled");
    });

    it("takes up a paying subscription no event told the board about, and alerts; one that doesn't pay only alerts", async () => {
      const b = await signUp();
      await db.update(schema.boardBilling).set({ stripeCustomerId: b.customer }).where(eq(schema.boardBilling.boardId, b.boardId));
      const hourAgo = Math.floor(Date.now() / 1000) - 3600;
      const missed = ours(b, { created: hourAgo });
      const c = await signUp();
      await db.update(schema.boardBilling).set({ stripeCustomerId: c.customer }).where(eq(schema.boardBilling.boardId, c.boardId));
      const unpaid = ours(c, { status: "unpaid", created: hourAgo });
      expect(await B.syncPlan(b.boardId)).toBe("free");
      await R.reconcileBilling();
      expect(await billing(b.boardId)).toMatchObject({ stripeSubscriptionId: missed.id, status: "active" });
      expect((await board(b.boardId))?.plan).toBe("paid");
      expect(await reasons(b.boardId)).toEqual(["untracked_live"]);
      expect((await billing(c.boardId))?.stripeSubscriptionId).toBeNull();
      expect(await reasons(c.boardId)).toEqual(["untracked_live"]);
      expect(fake.status(unpaid.id)).toBe("unpaid");
      // The next day the board's own is in order.
      await R.reconcileBilling(new Date(Date.now() + 2 * day));
      expect(await reasons(b.boardId)).toEqual(["untracked_live"]);
    });

    it("leaves a checkout that has only just finished to its events, and goes by the board's row as it is when it looks", async () => {
      const b = await signUp();
      await db.update(schema.boardBilling).set({ stripeCustomerId: b.customer }).where(eq(schema.boardBilling.boardId, b.boardId));
      const fresh = ours(b);
      await R.reconcileBilling();
      expect(await reasons(b.boardId)).toEqual([]);
      expect((await billing(b.boardId))?.stripeSubscriptionId).toBeNull();
      expect(fake.status(fresh.id)).toBe("active");

      // Board d's subscription lands while the check looks at board c, after the batch was read.
      const c = await signUp();
      const d = await signUp();
      const set = (x: { boardId: string; customer: string }, daysAgo: number) =>
        db
          .update(schema.boardBilling)
          .set({ stripeCustomerId: x.customer, reconciledAt: new Date(Date.now() - daysAgo * day) })
          .where(eq(schema.boardBilling.boardId, x.boardId));
      await set(c, 3);
      await set(d, 2);
      const late = ours(d, { created: Math.floor(Date.now() / 1000) - 3600 });
      const list = fake.client.subscriptions.list.bind(fake.client.subscriptions);
      const spy = vi.spyOn(fake.client.subscriptions, "list").mockImplementation(((p: { customer: string }) =>
        (async function* () {
          if (p.customer === c.customer) await created(late);
          yield* list(p as never);
        })()) as never);
      expect(await R.reconcileBilling()).toBe(2);
      spy.mockRestore();
      expect(await billing(d.boardId)).toMatchObject({ stripeSubscriptionId: late.id, status: "active" });
      expect(await reasons(d.boardId)).toEqual([]);
    });

    it("leaves alone a live subscription it closed before, and one another deployment closed, whatever is paid on it", async () => {
      const b = await signUp();
      await db.update(schema.boardBilling).set({ stripeCustomerId: b.customer }).where(eq(schema.boardBilling.boardId, b.boardId));
      const hourAgo = Math.floor(Date.now() / 1000) - 3600;
      const kept = ours(b, { created: hourAgo }); // closed here, then resumed by hand in the Dashboard
      const theirs = fake.subscription({ customer: b.customer, created: hourAgo, metadata: { board_id: b.boardId, ductmap_instance: "staging.example.com" } });
      for (const sub of [kept, theirs])
        await db.insert(schema.billingClosures).values({ subscriptionId: sub.id, boardId: b.boardId, kind: "superseded", since: new Date(0), doneAt: new Date() });
      fake.invoice(theirs.id);
      await R.reconcileBilling();
      expect(await reasons(b.boardId)).toEqual([]);
      expect((await billing(b.boardId))?.stripeSubscriptionId).toBeNull();
      expect((await closure(kept.id))?.doneAt).toBeTruthy();
      expect(fake.status(kept.id)).toBe("active");
    });

    it("doesn't take a duplicate's refunded payment for a late one when Stripe stamps it in the second the refunds were done", async () => {
      const b = await signUp();
      await created(ours(b));
      const dup = ours(b);
      const inv = fake.invoice(dup.id);
      await created(dup);
      expect(refunds()).toEqual([`refund ${inv.intent}`]);
      // Done in the very second it was paid, as Stripe's whole seconds can make it look.
      await db
        .update(schema.billingClosures)
        .set({ doneAt: new Date(inv.status_transitions.paid_at! * 1000) })
        .where(eq(schema.billingClosures.subscriptionId, dup.id));
      await R.reconcileBilling();
      expect(await reasons(b.boardId)).toEqual([]);
    });

    it("finds payments on closed subscriptions that no event told about: a superseded one's, and a duplicate's after its refunds", async () => {
      const b = await signUp();
      const old = ours(b, { status: "unpaid" });
      await created(old);
      await created(ours(b));
      const dup = ours(b);
      await created(dup);
      const seen = fake.invoice(dup.id, { paidAt: Math.floor(Date.now() / 1000) - 120 }); // before its refunds, so they saw it
      const lateOld = fake.invoice(old.id, { paidAt: Math.floor(Date.now() / 1000) - 60 });
      const lateDup = fake.invoice(dup.id, { paidAt: Math.floor(Date.now() / 1000) + 60 });
      const error = quiet();
      await R.reconcileBilling();
      // The webhook's alert for the same payment is the same one.
      await invoicePaid(lateOld);
      error.mockRestore();
      const found = await db.query.billingAlerts.findMany({ where: (a, { eq }) => eq(a.boardId, b.boardId) });
      expect(found.map((a) => [a.reason, a.invoiceId]).sort()).toEqual(
        [
          ["duplicate_paid_late", lateDup.id],
          ["paid_after_supersede", lateOld.id],
        ].sort(),
      );
      expect(found.some((a) => a.invoiceId === seen.id)).toBe(false);
    });

    it("raises one alert a day when looking fails, and doesn't count a deleted board's subscription still being closed as live", async () => {
      const b = await signUp();
      await created(ours(b));
      const c = await signUp();
      await created(ours(c));
      const gone = await signUp();
      const own = ours(gone);
      await created(own);
      fake.fail("subscriptions.cancel", errors.connection());
      const error = quiet();
      await deleteBoard(gone.boardId);
      expect(fake.status(own.id)).toBe("active");
      fake.fail("subscriptions.list", errors.server());
      fake.fail("subscriptions.list", errors.server());
      const now = new Date(Date.now() + 20 * day);
      await R.reconcileBilling(now);
      fake.fail("subscriptions.list", errors.server());
      await R.reconcileBilling(new Date(now.getTime() + day + 1000));
      error.mockRestore();
      const failed = (at: Date) => db.query.billingAlerts.findMany({ where: (a, { eq }) => eq(a.key, `check_failed:${at.toISOString().slice(0, 10)}`) });
      expect(await failed(now)).toHaveLength(1);
      expect(await failed(new Date(now.getTime() + day + 1000))).toHaveLength(1);
      expect(await reasons(gone.boardId)).toEqual(["closure_overdue"]);
    });

    it("stops and alerts once a day when Stripe refuses the key, and stays within its time", async () => {
      const b = await signUp();
      await created(ours(b));
      expect(await R.reconcileBilling(new Date(), -1)).toBe(0);
      const error = quiet();
      fake.fail("subscriptions.list", errors.auth());
      fake.fail("subscriptions.list", errors.auth());
      const now = new Date(Date.now() + 10 * day);
      await R.reconcileBilling(now);
      await R.reconcileBilling(now);
      error.mockRestore();
      const day10 = `stripe_refused:${now.toISOString().slice(0, 10)}`;
      expect(await db.query.billingAlerts.findMany({ where: (a, { eq }) => eq(a.key, day10) })).toHaveLength(1);
    });
  });
});
