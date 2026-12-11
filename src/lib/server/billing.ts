import "server-only";
import Stripe from "stripe";
import { and, asc, eq, gt, inArray, isNotNull, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import { revalidateTag } from "next/cache";
import { db, schema } from "@/db";
import { CONTACT_EMAIL } from "@/components/site/links";
import {
  deferredUntil,
  effectivePlan,
  isLive,
  isPaying,
  PAST_DUE_GRACE_DAYS,
  priceKey,
  readPriceKey,
  subscriptionPays,
  trialDaysLeft,
  type Period,
  type Plan,
  type PriceKey,
} from "@/lib/billing";
import { decide, paidSince, type Board, type Effect, type Missing, type Origin, type PaidInvoice, type State, type Sub } from "@/lib/billing-rules";
import { TRIAL_DAYS } from "@/lib/pricing";
import { billingAlertEmail, trialEndingEmail, trialStartedEmail } from "./emails";
import { appUrl, mode } from "./instance";
import { enqueue } from "./outbox";

/**
 * Ductmap Cloud's billing with Stripe (Settings → Plan & billing, prototypes/34). The policy is the pure `decide`
 * (src/lib/billing-rules.ts); this file fetches, locks, asks it, and carries out what it says.
 *
 * - Every new cloud board starts with `TRIAL_DAYS` of Pro, no card (`startTrial`, from sign-up). When it ends without
 *   a subscription the board goes back to Free (`trialJobs`, from the background jobs). Nothing is deleted.
 * - Boards made while billing was off get the same trial once it's on, from the background jobs (`backfillTrials`).
 * - Upgrading is Stripe Checkout (`checkoutUrl`); the card, invoices and cancelling are Stripe's customer portal
 *   (`portalUrl`). Back from Checkout, /api/stripe/return applies the subscription at once (`applyCheckout`).
 * - Stripe's webhook (`handleEvent`) only ever names a subscription. It's fetched fresh, with the board's stored one,
 *   and `decide` says what to do under the board's lock, so late, repeated or reordered events can't roll anything back.
 *   Stripe isn't called while a webhook holds the lock: closing a subscription (cancel, refund) is written down with
 *   the decision (`billing_closures`) and carried out after it (`settleClosure`).
 * - Disputes, early fraud warnings and refunds made outside Ductmap (or ours failing) raise an alert; a dispute, or a
 *   full refund of the latest payment, also cancels the subscription it's on.
 *   A request Stripe refuses for good is an alert too, and the event counts as done; anything else is retried.
 * - Deleting a board writes its subscriptions down to close in the delete's transaction (`endBilling`), and they're
 *   closed after it commits, so a delete that rolls back has cancelled nothing.
 * - What events miss is caught by the background jobs: `trialJobs` re-fetches stale rows, `sweepClosures` finishes
 *   closures, and `reconcileBilling` (./billing-reconcile) compares boards with Stripe once a day and raises alerts.
 * - `boards.plan` is the stored result of `effectivePlan` (src/lib/billing.ts); `syncPlan` keeps it current.
 *
 * Off unless the cloud has `STRIPE_SECRET_KEY`: no trial and no Plan & billing section. Self-hosted never bills.
 */

export const billingOn = () => mode() === "cloud" && !!process.env.STRIPE_SECRET_KEY;

/** The founding price ($9/$90, kept for as long as the subscription lasts) is offered while `FOUNDING_PRICE=on`. */
export const foundingOpen = () => process.env.FOUNDING_PRICE === "on";

const managedPayments = () => process.env.STRIPE_MANAGED_PAYMENTS === "true";

let client: Stripe | null = null;
export function stripe(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("Billing isn't set up: STRIPE_SECRET_KEY is missing.");
  // A slow Stripe never holds a page or the cron for long: 10 seconds, then it fails.
  client ??= new Stripe(key, { appInfo: { name: "Ductmap" }, maxNetworkRetries: 2, timeout: 10_000 });
  return client;
}

/** For tests: use this client instead of one made from the key. */
export function setStripeForTests(fake: Stripe | null) {
  client = fake;
}

/** A sentence for the page (the settings actions show it as it is). */
export class BillingError extends Error {}

/**
 * Which deployment made a subscription: our Checkout stamps `metadata.ductmap_instance` with the first name in
 * `DUCTMAP_INSTANCE` (APP_URL's host if unset). Later names in the comma list are accepted too, after a domain move.
 * Nothing is refunded or cancelled automatically unless it's ours (or, after a full refund of its latest payment, made
 * by hand), so a staging app or a restored copy sharing the Stripe account can't touch this deployment's customers, nor
 * this one theirs.
 */
const instanceNames = () => {
  const list = (process.env.DUCTMAP_INSTANCE ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  return list.length ? list : [new URL(appUrl()).host];
};
export const instanceTag = () => instanceNames()[0];
export const originOf = (metadata: Stripe.Metadata | null | undefined): Origin =>
  !metadata?.ductmap_instance ? "unnamed" : instanceNames().includes(metadata.ductmap_instance) ? "ours" : "other";

type Row = typeof schema.boardBilling.$inferSelect;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Q = typeof db | Tx;

export async function rowOf(boardId: string, q: Q = db): Promise<Row | null> {
  const [row] = await q.select().from(schema.boardBilling).where(eq(schema.boardBilling.boardId, boardId));
  return row ?? null;
}

/** Refreshes the board's cached pages. Only from a route or an action (never during a render); a no-op elsewhere. */
function expire(boardId: string) {
  try {
    revalidateTag(`board:${boardId}`, { expire: 0 });
  } catch {
    // Outside a request (a script or a test) there's no cache to refresh.
  }
}

/**
 * Runs `fn` in a transaction holding the board's billing lock: a transaction-scoped advisory lock, which a
 * transaction pooler keeps. Waiting gives up after 5 seconds (the webhook answers 500 and Stripe retries).
 */
async function locked<T>(boardId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`set local lock_timeout = '5s'`);
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`billing:${boardId}`}))`);
    return fn(tx);
  });
}

const mutexes = new Map<string, Promise<unknown>>();
/**
 * One at a time per board within this process, so a burst of events for one board queues here instead of each holding
 * a database connection while it waits for the lock. Other processes are kept out by the lock itself.
 */
async function serial<T>(boardId: string, fn: () => Promise<T>): Promise<T> {
  const run = (mutexes.get(boardId) ?? Promise.resolve()).then(fn, fn);
  const tail = run.catch(() => {});
  mutexes.set(boardId, tail);
  try {
    return await run;
  } finally {
    if (mutexes.get(boardId) === tail) mutexes.delete(boardId);
  }
}

/**
 * Stripe calls made while holding a lock (deleting a board): each one short and without retries, and all of them
 * before `end`, so the lock and the transaction are never held for long.
 */
function underLock(end: number): Stripe.RequestOptions {
  const left = end - Date.now();
  if (left <= 0) throw new Error("Stripe took too long.");
  return { timeout: Math.min(5000, left), maxNetworkRetries: 0 };
}

/** Stripe's error code, or Postgres's (Drizzle wraps those in `cause`). */
const codeOf = (error: unknown) => {
  const e = error as { code?: string; cause?: { code?: string } } | null;
  return e?.code ?? e?.cause?.code;
};
export const isMissing = (error: unknown) => codeOf(error) === "resource_missing";
/** The answer, or null when Stripe has no such object. */
const orNull = <T>(call: Promise<T>) => call.catch((error) => (isMissing(error) ? null : Promise.reject(error)));
export const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
const typeOf = (error: unknown) => (error as { type?: string } | null)?.type ?? "";
/**
 * Stripe's refusals of a request are final: 400s, 404s. Anything else (409, 429, 5xx, no connection, the database) is
 * worth a retry, and so is a key Stripe refuses: that's this deployment's to fix, and then the retry goes through. So
 * is a request that only collided with another one (the same idempotency key in use, a lock), whatever its class.
 */
const FINAL = new Set(["StripeInvalidRequestError", "StripeIdempotencyError", "StripeCardError"]);
const COLLIDED = new Set(["idempotency_key_in_use", "lock_timeout", "rate_limit"]);
export const final = (error: unknown) => {
  const status = (error as { statusCode?: number } | null)?.statusCode;
  return FINAL.has(typeOf(error)) && !COLLIDED.has(codeOf(error) ?? "") && status !== 409 && status !== 429;
};
/** Stripe refuses this deployment's key (401, 403): nothing works until a person fixes it. */
export const keyRefused = (error: unknown) => typeOf(error) === "StripeAuthenticationError" || typeOf(error) === "StripePermissionError";
export const idOf = (x: string | { id: string } | null | undefined) => (typeof x === "string" ? x : (x?.id ?? null));
const day = (now: Date) => now.toISOString().slice(0, 10);

/** When `error` is Stripe refusing the key, raises the alert for it (once a day) and says so. */
export async function alertIfKeyRefused(error: unknown, now: Date): Promise<boolean> {
  if (!keyRefused(error)) return false;
  await alert({ key: `stripe_refused:${day(now)}`, reason: "stripe_refused" }, `Stripe refuses this deployment's key: ${messageOf(error)}`);
  return true;
}

/** Works out the board's plan from its billing row and stores it if it changed. The one place `boards.plan` is set. */
export async function syncPlan(boardId: string, now = new Date(), tx?: Tx): Promise<Plan> {
  const run = async (q: Tx) => {
    const [b] = await q
      .select({ plan: schema.boards.plan, billing: schema.boardBilling })
      .from(schema.boards)
      .leftJoin(schema.boardBilling, eq(schema.boardBilling.boardId, schema.boards.id))
      .where(eq(schema.boards.id, boardId));
    if (!b) return { plan: "free" as Plan, changed: false };
    const plan = effectivePlan(mode(), b.billing, now);
    if (plan !== b.plan) await q.update(schema.boards).set({ plan }).where(eq(schema.boards.id, boardId));
    return { plan, changed: plan !== b.plan };
  };
  if (tx) return (await run(tx)).plan;
  const r = await locked(boardId, run);
  if (r.changed) expire(boardId);
  return r.plan;
}

/** Sign-up: a new cloud board's trial. Run inside sign-up's transaction; returns the plan to give the board. */
export async function startTrial(tx: Pick<typeof db, "insert">, boardId: string, now = new Date()): Promise<Plan> {
  if (!billingOn()) return "free";
  await tx.insert(schema.boardBilling).values({ boardId, trialEndsAt: new Date(now.getTime() + TRIAL_DAYS * 86_400_000) });
  return "paid";
}

/* ---------- Settings ---------- */

/**
 * What Settings shows about a board's plan. `state` is the one answer the header line and the plan card both use.
 * Invoices come separately, on demand (`listInvoices`), so Stripe never holds up Settings.
 */
export type BillingView = {
  plan: Plan;
  state: "comped" | "paying" | "trial" | "free";
  comped: boolean;
  trial: { endsAt: string; daysLeft: number } | null;
  subscription: { status: string; period: Period | null; founding: boolean; periodEnd: string | null; cancelAtPeriodEnd: boolean } | null;
  /** Upgrading now keeps the trial: the first payment is on this date. Null when it would be now. Checkout gets it back. */
  firstPaymentOn: string | null;
  foundingOpen: boolean;
  /** Stripe sells as the merchant of record (Managed Payments), so its receipts and Link support handle the rest. */
  managed: boolean;
  hasCustomer: boolean;
};

export async function billingView(board: { id: string; plan: Plan }, now = new Date()): Promise<BillingView> {
  const row = await rowOf(board.id);
  const trialLeft = trialDaysLeft(row?.trialEndsAt, now);
  const price = readPriceKey(row?.price);
  const subscribed = !!row?.stripeSubscriptionId && !!row.status && row.status !== "incomplete_expired";
  const trial = row?.trialEndsAt && trialLeft > 0 ? { endsAt: row.trialEndsAt.toISOString(), daysLeft: trialLeft } : null;
  return {
    plan: board.plan,
    state: row?.comped ? "comped" : row && subscriptionPays(row, now) ? "paying" : trial ? "trial" : "free",
    comped: !!row?.comped,
    trial,
    subscription: subscribed
      ? {
          status: row.status!,
          period: price?.period ?? null,
          founding: !!price?.founding,
          periodEnd: row.currentPeriodEnd?.toISOString() ?? null,
          cancelAtPeriodEnd: row.cancelAtPeriodEnd,
        }
      : null,
    firstPaymentOn: deferredUntil(row?.trialEndsAt, now)?.toISOString() ?? null,
    foundingOpen: foundingOpen(),
    managed: managedPayments(),
    hasCustomer: !!row?.stripeCustomerId,
  };
}

export type InvoiceRow = { id: string; date: string; amount: number; currency: string; status: string; label: string; pdf: string | null; url: string | null };

/** The board's last invoices, for Settings to load after it renders. Throws if Stripe can't be reached. */
export async function listInvoices(boardId: string): Promise<InvoiceRow[]> {
  const row = await rowOf(boardId);
  if (!row?.stripeCustomerId) return [];
  const list = await stripe().invoices.list({ customer: row.stripeCustomerId, limit: 6 });
  return list.data
    .filter((i) => i.status === "paid" || i.status === "open")
    .map((i) => ({
      id: i.id!,
      date: new Date((i.status_transitions.paid_at ?? i.created) * 1000).toISOString(),
      amount: i.status === "paid" ? i.amount_paid : i.amount_due,
      currency: i.currency,
      status: i.status!,
      label: i.lines.data[0]?.description ?? "Ductmap Cloud Pro",
      pdf: i.invoice_pdf ?? null,
      url: i.hosted_invoice_url ?? null,
    }));
}

async function priceFor(key: PriceKey): Promise<Stripe.Price> {
  const list = await stripe().prices.list({ lookup_keys: [key], active: true, limit: 1 });
  if (!list.data[0]) throw new BillingError(`Stripe has no price “${key}”. Run scripts/stripe-setup.mjs.`);
  return list.data[0];
}

/** The board's one Stripe customer, made on first use. The idempotency key keeps two quick clicks to one customer. */
async function customerFor(board: { id: string; name: string }, email: string): Promise<string> {
  const row = await rowOf(board.id);
  if (row?.stripeCustomerId) return row.stripeCustomerId;
  const customer = await stripe().customers.create(
    { email, name: board.name, metadata: { board_id: board.id } },
    { idempotencyKey: `ductmap-customer-${board.id}` },
  );
  await db
    .insert(schema.boardBilling)
    .values({ boardId: board.id, stripeCustomerId: customer.id })
    .onConflictDoUpdate({
      target: schema.boardBilling.boardId,
      set: { stripeCustomerId: sql`coalesce(${schema.boardBilling.stripeCustomerId}, excluded.stripe_customer_id)` },
    });
  expire(board.id);
  return (await rowOf(board.id))?.stripeCustomerId ?? customer.id;
}

/**
 * Expires a customer's open checkouts: this deployment's, and ones with no deployment's name. Never another's. One that
 * closed in the meantime (Stripe refuses to expire it) counts as done. With `end`, every call is `underLock(end)`.
 */
async function expireOpenCheckouts(customer: string, end?: number) {
  const opts = () => (end ? underLock(end) : undefined);
  for await (const c of stripe().checkout.sessions.list({ customer, status: "open", limit: 100 }, opts())) {
    if (originOf(c.metadata) === "other") continue;
    try {
      await stripe().checkout.sessions.expire(c.id, {}, opts());
    } catch (error) {
      const now = final(error) ? await orNull(stripe().checkout.sessions.retrieve(c.id, {}, opts())) : undefined;
      if (now === undefined || now?.status === "open") throw error;
    }
  }
}

const settingsUrl = (query = "") => `${appUrl()}/admin/settings${query}#billing`;

/**
 * Stripe Checkout for Pro. `firstPaymentOn` is what Settings showed (`BillingView.firstPaymentOn`): during the trial
 * the first payment waits for the trial's end, and if that answer changed since the page loaded, the owner is asked to
 * reload rather than charged differently. Any checkout the board left open is expired first, so two tabs can't both
 * subscribe.
 */
export async function checkoutUrl(
  board: { id: string; name: string },
  email: string,
  period: Period,
  firstPaymentOn: string | null,
  now = new Date(),
): Promise<string> {
  const row = await rowOf(board.id);
  if (row?.comped) throw new BillingError("This board is on Pro for free. There’s nothing to pay.");
  if (row && subscriptionPays(row, now)) throw new BillingError("This board is already on Pro. Manage it with “Payment and invoices”.");
  const trialEnd = deferredUntil(row?.trialEndsAt, now);
  if ((trialEnd?.toISOString() ?? null) !== firstPaymentOn)
    throw new BillingError("When the first payment is has changed since this page loaded. Reload it and try again.");
  const [price, customer] = await Promise.all([priceFor(priceKey(period, foundingOpen())), customerFor(board, email)]);
  await expireOpenCheckouts(customer);
  const metadata = { board_id: board.id, ductmap_instance: instanceTag() };
  const session = await stripe().checkout.sessions.create({
    mode: "subscription",
    customer,
    client_reference_id: board.id,
    line_items: [{ price: price.id, quantity: 1 }],
    subscription_data: { metadata, ...(trialEnd && { trial_end: Math.floor(trialEnd.getTime() / 1000) }) },
    metadata,
    success_url: `${appUrl()}/api/stripe/return?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: settingsUrl(),
    ...(managedPayments() ? { managed_payments: { enabled: true } } : { allow_promotion_codes: true }),
  });
  if (!session.url) throw new BillingError("Stripe didn’t return a checkout page. Try again.");
  return session.url;
}

/** Our portal configuration (scripts/stripe-setup.mjs tags it), or Stripe's default when there isn't one. */
let portalConfig: { id: string | undefined; at: number } | null = null;
async function portalConfiguration() {
  if (portalConfig && Date.now() - portalConfig.at < 3600_000) return portalConfig.id;
  const list = await stripe().billingPortal.configurations.list({ active: true, limit: 100 });
  portalConfig = { id: list.data.find((c) => c.metadata?.ductmap === "portal")?.id, at: Date.now() };
  return portalConfig.id;
}

/** Stripe's customer portal: the card, invoices, cancelling. */
export async function portalUrl(boardId: string): Promise<string> {
  const row = await rowOf(boardId);
  if (!row?.stripeCustomerId) throw new BillingError("There’s no billing to manage yet. Upgrade to Pro first.");
  const configuration = await portalConfiguration();
  const session = await stripe().billingPortal.sessions.create({
    customer: row.stripeCustomerId,
    return_url: settingsUrl(),
    ...(configuration && { configuration }),
  });
  return session.url;
}

/* ---------- Webhook: fetch, lock, decide, write down, carry out ---------- */

/** What `decide` reads of a subscription. */
function snapshot(s: Stripe.Subscription): Sub {
  const ends = s.items.data.map((i) => i.current_period_end).filter((n): n is number => typeof n === "number");
  const price = s.items.data[0]?.price;
  return {
    id: s.id,
    status: s.status,
    created: s.created * 1000,
    origin: originOf(s.metadata),
    customer: idOf(s.customer),
    // The price's `metadata.ductmap` survives a price being replaced; the lookup key moves to the new price.
    price: price?.metadata?.ductmap || price?.lookup_key || null,
    // A cancellation set for a date (`cancel_at`) ends it then, like one at the period's end.
    periodEnd: s.cancel_at ? new Date(s.cancel_at * 1000) : ends.length ? new Date(Math.max(...ends) * 1000) : null,
    cancelAtPeriodEnd: s.cancel_at_period_end || !!s.cancel_at,
    endedAt: s.ended_at ? new Date(s.ended_at * 1000) : s.canceled_at ? new Date(s.canceled_at * 1000) : null,
  };
}

/** A subscription from Stripe, or null when Stripe has no such subscription. */
export const fetchSub = (id: string, opts?: Stripe.RequestOptions): Promise<Stripe.Subscription | null> =>
  orNull(stripe().subscriptions.retrieve(id, {}, opts));
const view = (id: string, s: Stripe.Subscription | null): Sub | Missing => (s ? snapshot(s) : { id, missing: true });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Where = { kind: "live"; id: string } | { kind: "deleted"; id: string; deletedAt: Date } | { kind: "unknown"; id: null };

/**
 * The board a subscription is for: the one holding it, else its metadata's board (here, or deleted here), else the
 * board whose customer it is (here, or deleted here). `sub` is set when Stripe had to be asked.
 */
async function locate(subId: string): Promise<{ where: Where; sub?: Stripe.Subscription | null }> {
  const { boardBilling, boards, deletedBoards } = schema;
  const liveBy = async (column: typeof boardBilling.stripeSubscriptionId | typeof boardBilling.stripeCustomerId, value: string) =>
    (await db.select({ id: boardBilling.boardId }).from(boardBilling).where(eq(column, value)))[0]?.id;
  const held = await liveBy(boardBilling.stripeSubscriptionId, subId);
  if (held) return { where: { kind: "live", id: held } };
  const sub = await fetchSub(subId);
  const meta = sub?.metadata?.board_id;
  const customer = idOf(sub?.customer);
  if (meta && UUID.test(meta)) {
    if (await db.query.boards.findFirst({ where: eq(boards.id, meta), columns: { id: true } })) return { where: { kind: "live", id: meta }, sub };
    const [gone] = await db.select().from(deletedBoards).where(eq(deletedBoards.boardId, meta));
    if (gone) return { where: { kind: "deleted", id: meta, deletedAt: gone.deletedAt }, sub };
  }
  if (customer) {
    const id = await liveBy(boardBilling.stripeCustomerId, customer);
    if (id) return { where: { kind: "live", id }, sub };
    const [gone] = await db.select().from(deletedBoards).where(eq(deletedBoards.stripeCustomerId, customer));
    if (gone) return { where: { kind: "deleted", id: gone.boardId, deletedAt: gone.deletedAt }, sub };
  }
  return { where: { kind: "unknown", id: null }, sub };
}

/** The webhook's one path: a subscription, fetched fresh, decided on, and carried out. */
export async function processSub(subId: string, invoice?: PaidInvoice, now = new Date()): Promise<void> {
  const { where, sub } = await locate(subId);
  if (where.kind === "live") {
    // False: the board was deleted meanwhile. Start over, and find its tombstone.
    if (!(await serial(where.id, () => applyToBoard(where.id, subId, invoice, now)))) return processSub(subId, invoice, now);
    return;
  }
  const board: Board = where.kind === "deleted" ? { kind: "deleted", deletedAt: where.deletedAt } : { kind: "unknown" };
  for (const e of decide({ now, invoice, board, sub: view(subId, sub ?? null) })) {
    if (e.do === "cancel") await cancelSub(e.sub);
    else await perform(e, subId, where.id, now);
  }
}

/**
 * Decides on a subscription of a board that's here. Both subscriptions are fetched before the lock, so no connection
 * waits for Stripe. Under the lock the board's row has to be the one read before fetching: then nothing stored since
 * can be newer than what was fetched. Otherwise it's all fetched again. Closures are carried out after the commit, and
 * so is one left over from an earlier try; if that fails the error goes up, Stripe retries, and the sweep does too.
 * False when the board was deleted meanwhile.
 */
async function applyToBoard(boardId: string, subId: string, invoice: PaidInvoice | undefined, now: Date): Promise<boolean> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const before = await rowOf(boardId);
    const storedId = before?.stripeSubscriptionId;
    const [sub, stored] = await Promise.all([fetchSub(subId), storedId && storedId !== subId ? fetchSub(storedId) : undefined]);
    const result = await locked(boardId, async (tx) => {
      if (!(await tx.query.boards.findFirst({ where: eq(schema.boards.id, boardId), columns: { id: true } }))) return "gone";
      const row = await rowOf(boardId, tx);
      if (JSON.stringify(row) !== JSON.stringify(before)) return "changed";
      const [closed] = await tx.select().from(schema.billingClosures).where(eq(schema.billingClosures.subscriptionId, subId));
      const effects = decide({
        now,
        invoice,
        board: { kind: "live", row },
        sub: view(subId, sub),
        stored: storedId && stored !== undefined ? view(storedId, stored) : undefined,
        closure: closed && { kind: closed.kind, at: closed.createdAt },
      });
      for (const e of effects) await perform(e, subId, boardId, now, tx);
      return effects;
    });
    if (result === "gone") return false;
    if (result === "changed") continue;
    expire(boardId);
    const closing = result.flatMap((e) => (e.do === "close" ? [e.sub] : []));
    for (const id of new Set([...closing, subId])) await settleClosure(id, now);
    return true;
  }
  throw new Error(`Board ${boardId}'s billing kept changing; Stripe sends the event again.`);
}

/** Carries out an effect that only touches the database. Cancelling is `settleClosure`'s, or `processSub`'s. */
async function perform(e: Effect, subId: string, boardId: string | null, now: Date, tx?: Tx): Promise<void> {
  switch (e.do) {
    case "store":
      return store(tx!, boardId!, e.state, now);
    case "close":
      return writeClosure(tx!, boardId!, e, now);
    case "alert": {
      if (e.reason === "two_paying") {
        const detail = `Board ${boardId} pays through ${e.stored}, and an older subscription ${e.sub} pays too. Cancel and refund one of them by hand.`;
        return alert({ key: `two_paying:${e.sub}:${e.stored}`, reason: e.reason, boardId, subscriptionId: e.sub }, detail, tx);
      }
      const { id, amount, currency } = e.invoice;
      const what = e.reason === "paid_after_delete" ? "its board was deleted" : e.reason === "paid_after_cancel" ? "it ended" : "another one took its place";
      const detail = `Invoice ${id} of subscription ${e.sub} (board ${boardId}) was paid after ${what}. It wasn't refunded.`;
      return alert({ key: `${e.reason}:${id}`, reason: e.reason, boardId, subscriptionId: e.sub, invoiceId: id, amount, currency }, detail, tx);
    }
    case "ignore":
      console.info(`[ductmap] Stripe subscription ${subId}: nothing to do (${e.why}).`);
  }
}

async function store(tx: Tx, boardId: string, state: State, now: Date) {
  const values = { ...state, updatedAt: now };
  await tx
    .insert(schema.boardBilling)
    .values({ boardId, ...values })
    .onConflictDoUpdate({ target: schema.boardBilling.boardId, set: values });
  await syncPlan(boardId, now, tx);
}

/** Writes down that a subscription has to be closed, or, when it already is, that there's more to do. */
async function writeClosure(tx: Tx, boardId: string, e: Extract<Effect, { do: "close" }>, now: Date) {
  const c = schema.billingClosures;
  const doneAt = e.settled ? now : null;
  await tx
    .insert(c)
    .values({ subscriptionId: e.sub, boardId, kind: e.kind, since: e.since, createdAt: now, armedAt: now, doneAt })
    .onConflictDoUpdate({ target: c.subscriptionId, set: { version: sql`${c.version} + 1`, armedAt: now, doneAt } });
}

/**
 * Carries out a closure that's still pending: cancels the subscription, voids its open invoices, and for a duplicate
 * refunds every payment on it since it began. Safe to repeat. Only this deployment's subscriptions are touched (and, for
 * a deleted board, ones with no name), checked again here, so a copy of the database elsewhere on the same Stripe
 * account can't act on them. A failure worth retrying is noted and goes up (a refused key raises its alert too); one
 * Stripe is final about raises an alert for a person, and isn't tried again.
 */
export async function settleClosure(subId: string, now = new Date()): Promise<void> {
  const c = schema.billingClosures;
  const [due] = await db
    .select()
    .from(c)
    .where(and(eq(c.subscriptionId, subId), isNull(c.doneAt)));
  if (!due) return;
  const about = { boardId: due.boardId, subscriptionId: subId };
  // Versioned, so a failure in a later round isn't taken for this one's alert.
  const failed = (detail: string) => alert({ key: `close_failed:${subId}:${due.version}`, reason: "close_failed", ...about }, detail);
  try {
    const [holder] = await db.select({ id: schema.boardBilling.boardId }).from(schema.boardBilling).where(eq(schema.boardBilling.stripeSubscriptionId, subId));
    const sub = holder ? undefined : await fetchSub(subId);
    const origin = sub ? originOf(sub.metadata) : null;
    if (holder) {
      // The rules never store a closed one. If it's happened anyway (a restored database), a person decides.
      await alert(
        { key: `closing_stored:${subId}`, reason: "closing_stored", ...about },
        `Subscription ${subId} was to be closed, but board ${holder.id} holds it.`,
      );
    } else if (!sub) {
      if (due.kind === "duplicate") await failed(`Subscription ${subId} (a duplicate) is gone from Stripe, so its payments couldn't be refunded. Check them by hand.`);
    } else if (origin !== "ours" && !(origin === "unnamed" && due.kind === "deleted")) {
      console.warn(`[ductmap] Not closing subscription ${subId} (${due.kind}): it isn't this deployment's.`);
    } else {
      console.warn(`[ductmap] Closing subscription ${subId} (board ${due.boardId}): ${due.kind}.`);
      if (isLive(sub.status)) await cancelSub(subId);
      for (const id of await openInvoices(subId)) await voidInvoice(id, subId);
      if (due.kind === "duplicate") await refundAll(due);
    }
  } catch (error) {
    await db
      .update(c)
      .set({ triedAt: now, lastError: messageOf(error) })
      .where(eq(c.subscriptionId, subId));
    await alertIfKeyRefused(error, now);
    if (!final(error)) throw error;
    await failed(`Closing subscription ${subId} (${due.kind}) failed: ${messageOf(error)}`);
  }
  await db
    .update(c)
    .set({ doneAt: now, triedAt: now })
    .where(and(eq(c.subscriptionId, subId), eq(c.version, due.version)));
}

/** Background job: closures whose work didn't finish, tried again on each run of the jobs, until Stripe is done or final. */
export async function sweepClosures(now = new Date(), budgetMs = 20_000): Promise<number> {
  if (!billingOn()) return 0;
  const c = schema.billingClosures;
  const end = Date.now() + budgetMs;
  const due = await db
    .select({ id: c.subscriptionId })
    .from(c)
    .where(and(isNull(c.doneAt), lt(sql`greatest(${c.armedAt}, ${c.triedAt})`, new Date(now.getTime() - 5 * 60_000).toISOString())))
    .orderBy(asc(sql`greatest(${c.armedAt}, ${c.triedAt})`))
    .limit(20);
  return settleEach(
    due.map((x) => x.id),
    now,
    end,
  );
}

async function settleEach(ids: string[], now: Date, end = Infinity): Promise<number> {
  let settled = 0;
  for (const id of ids) {
    if (Date.now() >= end) break;
    await settleClosure(id, now).then(
      () => settled++,
      (error) => console.error(`[ductmap] Closing subscription ${id} failed, trying again later:`, messageOf(error)),
    );
  }
  return settled;
}

/**
 * Right after a board's delete commits: closes the subscriptions `endBilling` wrote down. What fails here, or doesn't
 * fit in `budgetMs`, is left to the sweep.
 */
export const closeAfterDelete = (ids: string[], now = new Date(), budgetMs = 30_000) => settleEach(ids, now, Date.now() + budgetMs);

/**
 * Cancels a subscription, no refund. No idempotency key: Stripe would replay a 500 under it for a day. Cancelling one
 * that's cancelled already is `resource_missing`, which counts as done, and so does one that turns out to have ended (a
 * timeout after Stripe acted).
 */
async function cancelSub(id: string, opts?: Stripe.RequestOptions) {
  try {
    await stripe().subscriptions.cancel(id, {}, opts);
  } catch (error) {
    if (isMissing(error)) return;
    const now = await fetchSub(id, opts).catch(() => undefined);
    if (now === undefined || (now && isLive(now.status))) throw error;
  }
}

async function openInvoices(subscription: string, opts?: Stripe.RequestOptions): Promise<string[]> {
  const ids: string[] = [];
  for await (const i of stripe().invoices.list({ subscription, status: "open", limit: 100 }, opts)) ids.push(i.id!);
  return ids;
}

/**
 * Voids an invoice so its link stops being payable. One Stripe refuses (a payment already under way) is only logged: if
 * that payment goes through, its `invoice.paid` is refunded (a duplicate) or raises an alert. A refused key goes up.
 */
async function voidInvoice(id: string, subscription: string, opts?: Stripe.RequestOptions) {
  try {
    await stripe().invoices.voidInvoice(id, {}, opts);
  } catch (error) {
    if (!final(error)) throw error;
    console.error(`[ductmap] Couldn't void invoice ${id} of subscription ${subscription}:`, messageOf(error));
  }
}

/**
 * Refunds every payment on a duplicate since it began. The key and the parameters never change, so a repeat gets
 * Stripe's first answer, and a later one finds the charge refunded already. A payment Stripe won't refund (disputed,
 * say), a refund that comes back failed or waiting on the customer, and a payment that wasn't made through Stripe (one
 * recorded by hand) raise an alert and don't hold up the others; a refund that fails later is `refund.failed`'s. Once
 * its board is deleted, payments from then on aren't refunded: they're alerts (`decide`).
 */
async function refundAll(due: typeof schema.billingClosures.$inferSelect) {
  const [gone] = await db.select({ at: schema.deletedBoards.deletedAt }).from(schema.deletedBoards).where(eq(schema.deletedBoards.boardId, due.boardId));
  for await (const invoice of stripe().invoices.list({ subscription: due.subscriptionId, status: "paid", limit: 100 })) {
    for await (const p of stripe().invoicePayments.list({ invoice: invoice.id!, status: "paid", limit: 100 })) {
      const paidAt = new Date((p.status_transitions.paid_at ?? p.created) * 1000);
      if (!paidSince(paidAt, due.since) || (gone && paidSince(paidAt, gone.at))) continue;
      const intent = idOf(p.payment.payment_intent);
      const charge = idOf(p.payment.charge);
      const what = intent ?? charge ?? idOf(p.payment.payment_record) ?? p.id;
      const about = { boardId: due.boardId, subscriptionId: due.subscriptionId, invoiceId: invoice.id, amount: p.amount_paid ?? p.amount_requested, currency: p.currency };
      const failed = (why: string) =>
        alert({ key: `refund_failed:${what}`, reason: "refund_failed", ...about }, `Refunding ${what} (invoice ${invoice.id}, subscription ${due.subscriptionId}, a duplicate) failed: ${why}`);
      if (!intent && !charge) {
        await failed("it wasn't paid through Stripe, so it can't be refunded here. Refund it by hand.");
        continue;
      }
      try {
        const refund = await stripe().refunds.create(
          { ...(intent ? { payment_intent: intent } : { charge: charge! }), metadata: { ductmap: "refund", ductmap_instance: instanceTag() } },
          { idempotencyKey: `refund-${what}` },
        );
        if (refund.status === "failed" || refund.status === "canceled" || refund.status === "requires_action") {
          await failed(`Stripe has the refund ${refund.id} as ${refund.status}${refund.failure_reason ? ` (${refund.failure_reason})` : ""}.`);
        }
      } catch (error) {
        if (codeOf(error) === "charge_already_refunded") continue;
        if (!final(error)) throw error;
        await failed(messageOf(error));
      }
    }
  }
}

/**
 * How much of a paid invoice hasn't been refunded: refunds that succeeded or are under way count, ours or anyone's. A
 * payment recorded by hand counts as not refunded, as Stripe can't tell.
 */
export async function unrefunded(invoiceId: string): Promise<number> {
  let left = 0;
  for await (const p of stripe().invoicePayments.list({ invoice: invoiceId, status: "paid", limit: 100 })) {
    const intent = idOf(p.payment.payment_intent);
    const charge = idOf(p.payment.charge);
    let paid = p.amount_paid ?? p.amount_requested;
    if (intent || charge) {
      for await (const r of stripe().refunds.list({ ...(intent ? { payment_intent: intent } : { charge: charge! }), limit: 100 })) {
        if (r.status === "succeeded" || r.status === "pending") paid -= r.amount;
      }
    }
    left += Math.max(0, paid);
  }
  return left;
}

export type Alert = Omit<typeof schema.billingAlerts.$inferInsert, "id" | "createdAt">;
export const alertEmail = () => process.env.BILLING_ALERT_EMAIL?.trim() || CONTACT_EMAIL;

/** Something billing won't settle by itself: stored and emailed together, once per `key`, and logged. */
export async function alert(a: Alert, detail: string, tx?: Tx): Promise<void> {
  const write = async (q: Tx) => {
    const made = await q.insert(schema.billingAlerts).values(a).onConflictDoNothing().returning({ id: schema.billingAlerts.id });
    if (!made.length) return;
    console.error(`[ductmap] Billing alert (${a.reason}): ${detail}`);
    await enqueue({ ...billingAlertEmail(a, detail), to: alertEmail(), kind: "billing_alert" }, q);
  };
  return tx ? write(tx) : db.transaction(write);
}

/**
 * Back from Checkout (/api/stripe/return): look at the session now instead of waiting for the webhook. `done` only
 * when the board ended up paying through this session's subscription; `pending` while the payment is processing (or
 * Stripe can't be reached); `other` when the session isn't this board's.
 */
export async function applyCheckout(
  boardId: string,
  session: Pick<Stripe.Checkout.Session, "client_reference_id" | "status" | "subscription">,
  now = new Date(),
) {
  if (session.client_reference_id !== boardId) return "other" as const;
  const subId = idOf(session.subscription);
  if (session.status !== "complete" || !subId) return "pending" as const;
  try {
    await processSub(subId, undefined, now);
  } catch (error) {
    console.error("[ductmap] Checking a checkout failed:", messageOf(error));
    return "pending" as const;
  }
  const row = await rowOf(boardId);
  return row?.stripeSubscriptionId === subId && subscriptionPays(row, now) ? ("done" as const) : ("pending" as const);
}

/** A Checkout session by id; null when the id is malformed or Stripe doesn't know it, "error" when Stripe can't answer. */
export async function checkoutSession(sessionId: string): Promise<Stripe.Checkout.Session | null | "error"> {
  if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId)) return null;
  return orNull(stripe().checkout.sessions.retrieve(sessionId)).catch((error) => {
    console.error("[ductmap] Reading a checkout session failed:", messageOf(error));
    return "error" as const;
  });
}

/**
 * The webhook's work for one event. Billing events only name a subscription (and, for `invoice.paid`, the payment);
 * disputes, fraud warnings and failed refunds name a payment, and raise an alert. A failure goes up and Stripe sends the
 * event again, unless Stripe refused a request for good: retrying couldn't help, so that's an alert, and the event done.
 */
export async function handleEvent(event: Stripe.Event, now = new Date()): Promise<void> {
  try {
    await handle(event, now);
  } catch (error) {
    if ((await alertIfKeyRefused(error, now)) || !final(error)) throw error;
    await alert(
      { key: `event_failed:${event.id}`, reason: "event_failed" },
      `Stripe event ${event.id} (${event.type}) couldn't be handled, and trying again wouldn't help: ${messageOf(error)}`,
    );
  }
}

async function handle(event: Stripe.Event, now: Date): Promise<void> {
  const o = event.data.object as unknown as Record<string, unknown>;
  if (event.type.startsWith("checkout.session.")) {
    const session = o as unknown as Stripe.Checkout.Session;
    const subId = idOf(session.subscription);
    if (session.mode === "subscription" && subId) await processSub(subId, undefined, now);
  } else if (event.type.startsWith("customer.subscription.")) {
    await processSub((o as unknown as Stripe.Subscription).id, undefined, now);
  } else if (event.type === "invoice.paid" || event.type === "invoice.payment_failed") {
    const i = o as unknown as Stripe.Invoice;
    const subId = idOf(i.parent?.subscription_details?.subscription);
    // When it was paid, not when it was made: a bank debit can start before a board's delete and settle after.
    const paid =
      event.type === "invoice.paid" && i.id
        ? { id: i.id, paidAt: new Date((i.status_transitions?.paid_at ?? i.created) * 1000), amount: i.amount_paid, currency: i.currency }
        : undefined;
    if (subId) await processSub(subId, paid, now);
  } else if (event.type === "charge.dispute.created" || event.type === "charge.dispute.funds_withdrawn" || event.type === "charge.dispute.closed") {
    const kind = event.type === "charge.dispute.created" ? "created" : event.type === "charge.dispute.closed" ? "closed" : "escalated";
    await onDispute(o as unknown as Stripe.Dispute, kind, now);
  } else if (event.type === "radar.early_fraud_warning.created") {
    await onFraudWarning(o as unknown as Stripe.Radar.EarlyFraudWarning);
  } else if (event.type === "refund.failed" || event.type === "refund.updated") {
    const r = o as unknown as Stripe.Refund;
    if (event.type === "refund.failed" || r.status === "failed" || r.status === "canceled") await onRefundFailed(r);
  } else if (event.type === "charge.refunded") {
    await onChargeRefunded(o as unknown as Stripe.Charge, now);
  }
}

/* ---------- Disputes, fraud warnings, refunds ---------- */

type Payment = { subId: string; invoiceId: string; boardId: string | null; sub: Stripe.Subscription | null; origin: Origin | null };

/**
 * The subscription a payment (a PaymentIntent, or a charge) was for, through its invoice, and that one's board here,
 * with who made it (`origin`, null when Stripe no longer has it). Null when it isn't a subscription's, or no board here
 * (or deleted here) has it.
 */
async function paymentOf(intent: string | null, charge: string | null): Promise<Payment | null> {
  const pi = intent ?? (charge ? idOf((await orNull(stripe().charges.retrieve(charge)))?.payment_intent) : null);
  if (!pi) return null;
  const { data } = await stripe().invoicePayments.list({ payment: { type: "payment_intent", payment_intent: pi }, limit: 1 });
  const invoiceId = idOf(data[0]?.invoice);
  const invoice = invoiceId ? await orNull(stripe().invoices.retrieve(invoiceId)) : null;
  const subId = idOf(invoice?.parent?.subscription_details?.subscription);
  if (!invoiceId || !subId) return null;
  const { where, sub: fetched } = await locate(subId);
  if (where.kind === "unknown") return null;
  const sub = fetched === undefined ? await fetchSub(subId) : fetched;
  return { subId, invoiceId, boardId: where.id, sub, origin: sub ? originOf(sub.metadata) : null };
}

const paymentLine = (charge: string | null, p: Payment) => `charge ${charge ?? "?"} (invoice ${p.invoiceId}, subscription ${p.subId}, board ${p.boardId})`;
const notOurs = (p: Payment | null): p is null => !p || p.origin === "other";

/**
 * Ends a subscription for money that went back to the customer (a dispute, a full refund): cancelled if it's live, and
 * its open invoices voided, so a renewal link from when it was past due can't charge it afterwards. Then its board's row
 * catches up. All of it again on a retry, also when the cancel went through the first time.
 */
async function endForMoneyBack(p: Payment, now: Date) {
  if (p.sub && isLive(p.sub.status)) await cancelSub(p.subId);
  for (const id of await openInvoices(p.subId)) await voidInvoice(id, p.subId);
  await processSub(p.subId, undefined, now);
}

/**
 * A customer disputed a payment with their bank. The dispute takes the money back already, so nothing is refunded:
 * this deployment's subscription is cancelled at once and its open invoices voided (its board then falls to Free like
 * any cancelled one), and a person hears about it. An inquiry (`warning_…`, no money taken back yet) is only an alert,
 * until it escalates: `charge.dispute.funds_withdrawn` (`escalated`) counts as a dispute whatever its status, and comes
 * for every chargeback, so it shares the dispute's alert. The outcome, when a dispute closes, is an alert too. Disputes
 * on payments that aren't ours are logged.
 */
async function onDispute(d: Stripe.Dispute, kind: "created" | "escalated" | "closed", now: Date) {
  const charge = idOf(d.charge);
  const p = await paymentOf(idOf(d.payment_intent), charge);
  if (notOurs(p)) {
    console.info(`[ductmap] Dispute ${d.id} on ${charge}: not a payment for a board here.`);
    return;
  }
  const about = { boardId: p.boardId, subscriptionId: p.subId, invoiceId: p.invoiceId, amount: d.amount, currency: d.currency };
  if (kind === "closed") {
    await alert({ key: `dispute_closed:${d.id}`, reason: "dispute_closed", ...about }, `The dispute ${d.id} on ${paymentLine(charge, p)} closed: ${d.status}.`);
    return;
  }
  const inquiry = kind === "created" && d.status.startsWith("warning_");
  const ours = p.origin === "ours" && !inquiry;
  const outcome = inquiry
    ? "It's an inquiry, not a chargeback yet, so its subscription was left as it is."
    : ours
      ? p.sub && isLive(p.sub.status)
        ? "Its subscription is cancelled now, without a refund, and its open invoices voided."
        : "Its subscription had ended already; its open invoices are voided."
      : p.origin === null
        ? "Stripe no longer has its subscription, so there was nothing to cancel."
        : "Its subscription was made by hand, so it was left as it is.";
  // The alert first, so a cancel that fails can't hold it up.
  await alert(
    { key: inquiry ? `dispute:${d.id}:inquiry` : `dispute:${d.id}`, reason: "dispute", ...about },
    `The customer disputed ${paymentLine(charge, p)}: dispute ${d.id}, ${d.reason}${kind === "escalated" ? ", and the money was taken back" : ""}. ${outcome}`,
  );
  if (ours) await endForMoneyBack(p, now);
}

/** Stripe warns that a payment may be fraud: a person can refund it before it turns into a dispute. Nothing automatic. */
async function onFraudWarning(w: Stripe.Radar.EarlyFraudWarning) {
  const charge = idOf(w.charge);
  const p = await paymentOf(idOf(w.payment_intent), charge);
  if (notOurs(p)) {
    console.info(`[ductmap] Early fraud warning ${w.id} on ${charge}: not a payment for a board here.`);
    return;
  }
  await alert(
    { key: `fraud_warning:${w.id}`, reason: "fraud_warning", boardId: p.boardId, subscriptionId: p.subId, invoiceId: p.invoiceId },
    `Stripe warns that ${paymentLine(charge, p)} may be fraud (${w.fraud_type}). Refunding it now avoids a dispute.`,
  );
}

/**
 * A refund failed or was cancelled after Stripe first took it (`refund.failed`, or `refund.updated` to failed or
 * canceled). One of this deployment's (a duplicate's) gets the same alert as one refused at once. One made outside
 * Ductmap, on a payment for a board here, is an alert too: if a full refund ended the subscription, the customer may
 * have lost both. Another deployment's refunds, and ones on its subscriptions, are none of this one's business.
 */
async function onRefundFailed(r: Stripe.Refund) {
  const mine = r.metadata?.ductmap === "refund";
  if (mine && originOf(r.metadata) === "other") return;
  const what = idOf(r.payment_intent) ?? idOf(r.charge) ?? r.id;
  const p = await paymentOf(idOf(r.payment_intent), idOf(r.charge));
  const why = r.failure_reason ? ` (${r.failure_reason})` : "";
  if (mine) {
    if (p?.origin === "other") return;
    await alert(
      { key: `refund_failed:${what}`, reason: "refund_failed", boardId: p?.boardId, subscriptionId: p?.subId, invoiceId: p?.invoiceId, amount: r.amount, currency: r.currency },
      `The refund ${r.id} of ${what} ${r.status === "canceled" ? "was cancelled" : "failed"}${why}. Refund it by hand.`,
    );
    return;
  }
  if (notOurs(p)) {
    console.info(`[ductmap] Refund ${r.id} of ${what} ${r.status}: not a payment for a board here.`);
    return;
  }
  await alert(
    { key: `refund_failed:${r.id}`, reason: "refund_failed", boardId: p.boardId, subscriptionId: p.subId, invoiceId: p.invoiceId, amount: r.amount, currency: r.currency },
    `The refund ${r.id} of ${paymentLine(idOf(r.charge), p)}, made outside Ductmap, ${r.status === "canceled" ? "was cancelled" : "failed"}${why}. If a full refund ended the subscription, the customer has neither: refund them again or restore it.`,
  );
}

/** The subscription's latest payment: its newest paid invoice with money on it. Null when Stripe no longer has it. */
async function latestPaid(subscription: string): Promise<Stripe.Invoice | null | undefined> {
  try {
    for await (const i of stripe().invoices.list({ subscription, status: "paid", limit: 10 })) if (i.amount_paid > 0) return i;
    return undefined;
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

/**
 * A payment was refunded outside Ductmap: in the Dashboard, or by Link's support under Managed Payments. Ductmap's own
 * refunds (a duplicate's) are accounted for already. What counts is what Stripe has as refunded now (succeeded or under
 * way), not what the event says, so a refund that failed before a retry ends nothing. A full refund of the
 * subscription's latest payment, on this deployment's subscription or one made by hand, ends it as the Terms say:
 * cancelled at once (nothing more refunded), its open invoices voided, and the board falls to Free. A partial one, or
 * one of an older payment, is only an alert, and so is one whose subscription is gone from Stripe. Refunds on payments
 * that aren't ours are logged.
 */
async function onChargeRefunded(c: Stripe.Charge, now: Date) {
  const refunds: Stripe.Refund[] = [];
  for await (const r of stripe().refunds.list({ charge: c.id, limit: 100 })) refunds.push(r);
  const back = refunds.filter((r) => r.status === "succeeded" || r.status === "pending");
  const sum = (list: Stripe.Refund[]) => list.reduce((t, r) => t + r.amount, 0);
  const own = sum(back.filter((r) => r.metadata?.ductmap === "refund"));
  const refunded = sum(back.filter((r) => r.metadata?.ductmap !== "refund"));
  // Stripe counts more as refunded (on the charge as it is now, not the event's copy) than the refunds it lists as done
  // or under way: nothing is ended on that, but a person looks, so a refund Ductmap can't see (one still needing action,
  // say) doesn't pass unnoticed.
  const unlisted = !refunded && c.amount_refunded > own && (await stripe().charges.retrieve(c.id)).amount_refunded > own;
  if (!refunded && !unlisted) return;
  const p = await paymentOf(idOf(c.payment_intent), c.id);
  if (notOurs(p)) {
    console.info(`[ductmap] Charge ${c.id} was refunded: not a payment for a board here.`);
    return;
  }
  if (unlisted) {
    await alert(
      { key: `refunded:${c.id}:unlisted`, reason: "refunded", boardId: p.boardId, subscriptionId: p.subId, invoiceId: p.invoiceId, amount: c.amount_refunded - own, currency: c.currency },
      `Stripe has ${paymentLine(c.id, p)} as refunded, but lists no refund made outside Ductmap that went through or is under way, so the subscription was left as it is. Check the payment in the Dashboard.`,
    );
    return;
  }
  const latest = await latestPaid(p.subId);
  const ends = !!latest && latest.id === p.invoiceId && refunded >= latest.amount_paid && (p.origin === "ours" || p.origin === "unnamed");
  const outcome =
    latest === null
      ? "Stripe no longer has its subscription, so there was nothing to cancel."
      : !ends
        ? "It wasn't all of the latest payment, so the subscription was left as it is."
        : p.sub && isLive(p.sub.status)
          ? "It was all of the latest payment, so the subscription is cancelled now, without another refund, and its open invoices voided."
          : "It was all of the latest payment; the subscription had ended already, and its open invoices are voided.";
  await alert(
    { key: `refunded:${c.id}:${refunded}`, reason: "refunded", boardId: p.boardId, subscriptionId: p.subId, invoiceId: p.invoiceId, amount: refunded, currency: c.currency },
    `${paymentLine(c.id, p)} was refunded outside Ductmap (${(refunded / 100).toFixed(2)} ${c.currency.toUpperCase()} in all). ${outcome}`,
  );
  if (ends) await endForMoneyBack(p, now);
}

/* ---------- Background jobs ---------- */

/** No subscription, or one that isn't paying: the boards the trial jobs look at. */
const notPaying = or(isNull(schema.boardBilling.status), sql`${schema.boardBilling.status} not in ('active', 'trialing', 'past_due')`);
const graceOver = (now: Date) =>
  and(eq(schema.boardBilling.status, "past_due"), lte(schema.boardBilling.pastDueSince, new Date(now.getTime() - PAST_DUE_GRACE_DAYS * 86_400_000)));

/**
 * Background job (cloud, from /api/cron/jobs after the outbox), safe to run often and at once:
 * - boards whose trial ended without a paying subscription (or whose past-due grace ran out) go back to Free;
 * - stored subscriptions the webhook went quiet about are fetched again (`repairStale`), until `end`, or until Stripe
 *   refuses the key;
 * - owners hear about a trial ending three days ahead, once.
 */
export async function trialJobs(now = new Date(), end = Infinity): Promise<{ expired: number; repaired: number; reminded: number }> {
  if (mode() !== "cloud") return { expired: 0, repaired: 0, reminded: 0 };
  const ended = await db
    .select({ id: schema.boards.id })
    .from(schema.boards)
    .innerJoin(schema.boardBilling, eq(schema.boardBilling.boardId, schema.boards.id))
    .where(
      and(
        eq(schema.boards.plan, "paid"),
        eq(schema.boardBilling.comped, false),
        or(isNull(schema.boardBilling.trialEndsAt), lte(schema.boardBilling.trialEndsAt, now)),
        or(notPaying, graceOver(now)),
      ),
    );
  let expired = 0;
  for (const b of ended) if ((await syncPlan(b.id, now)) === "free") expired++;
  return { expired, repaired: await repairStale(now, end), reminded: await remindTrials(now) };
}

/** Looked at without news from Stripe: a past-due one gets its grace stamp if it had none, so its 14 days still run. */
async function touch(boardId: string, now: Date) {
  await db
    .update(schema.boardBilling)
    .set({
      updatedAt: now,
      pastDueSince: sql`case when ${schema.boardBilling.status} = 'past_due' then coalesce(${schema.boardBilling.pastDueSince}, ${now.toISOString()}::timestamptz) else ${schema.boardBilling.pastDueSince} end`,
    })
    .where(eq(schema.boardBilling.boardId, boardId));
  expire(boardId);
}

/**
 * Missed webhooks: a paying subscription whose period ended over a day ago (at most hourly per board), and past-due
 * ones at least twice a day, are fetched again, oldest first, 20 a run. One Stripe no longer has counts as cancelled.
 * A failure moves the board to the back of the line.
 */
async function repairStale(now: Date, end: number): Promise<number> {
  const ago = (ms: number) => new Date(now.getTime() - ms);
  const stale = await db
    .select({ boardId: schema.boardBilling.boardId, sub: schema.boardBilling.stripeSubscriptionId })
    .from(schema.boardBilling)
    .where(
      and(
        isNotNull(schema.boardBilling.stripeSubscriptionId),
        or(
          and(
            inArray(schema.boardBilling.status, ["active", "trialing", "past_due"]),
            lt(schema.boardBilling.currentPeriodEnd, ago(86_400_000)),
            lt(schema.boardBilling.updatedAt, ago(3600_000)),
          ),
          and(eq(schema.boardBilling.status, "past_due"), lt(schema.boardBilling.updatedAt, ago(12 * 3600_000))),
        ),
      ),
    )
    .orderBy(asc(schema.boardBilling.updatedAt))
    .limit(20);
  let repaired = 0;
  for (const s of stale) {
    if (Date.now() >= end) break;
    try {
      // Without a Stripe key there's nothing to ask: the past-due grace still gets its stamp, and runs out.
      if (billingOn()) await processSub(s.sub!, undefined, now);
      else await touch(s.boardId, now);
      repaired++;
    } catch (error) {
      console.error(`[ductmap] Re-checking board ${s.boardId}'s subscription failed:`, messageOf(error));
      await touch(s.boardId, now);
      // A key Stripe refuses fails every one of them: once is enough, with its alert.
      if (await alertIfKeyRefused(error, now)) break;
    }
  }
  return repaired;
}

/** A board's owners' email addresses. */
const ownerEmails = (boardId: string, q: Q = db) =>
  q
    .select({ email: schema.users.email })
    .from(schema.members)
    .innerJoin(schema.users, eq(schema.users.id, schema.members.userId))
    .where(and(eq(schema.members.boardId, boardId), eq(schema.members.role, "owner")));

/** How many boards one run of `backfillTrials` looks at, at most. */
export const BACKFILL_BATCH = 100;

/**
 * Never had a trial, a subscription or a comp: a board made while billing was off. Its row, if it has one, only holds
 * the Stripe customer of a checkout it started and didn't finish. New boards always get `trialEndsAt` at sign-up, and
 * `stripeSubscriptionId` is never cleared, so a board stops matching once it's had either.
 */
const neverTried = and(isNull(schema.boardBilling.trialEndsAt), eq(schema.boardBilling.comped, false), isNull(schema.boardBilling.stripeSubscriptionId));

/**
 * Background job (cloud, billing on): boards made before billing was turned on get the trial new boards get,
 * `TRIAL_DAYS` of Pro from now, once each, and their owners an email saying so (the Terms promise one). Boards with a
 * trial of their own (ended or not), a subscription or a comp are left alone, so it does nothing after the first
 * runs. At most `BACKFILL_BATCH` boards a run, oldest first, and none started after `end`: the rest go on the next run.
 * Each board is done under its billing lock, in one transaction with its plan and email, so a board deleted meanwhile
 * is skipped, and a run cut off or run twice at once gives no board two trials or two emails.
 */
export async function backfillTrials(now = new Date(), end = Infinity): Promise<number> {
  if (!billingOn()) return 0;
  const due = await db
    .select({ id: schema.boards.id })
    .from(schema.boards)
    .leftJoin(schema.boardBilling, eq(schema.boardBilling.boardId, schema.boards.id))
    .where(and(ne(schema.boards.plan, "self"), or(isNull(schema.boardBilling.boardId), neverTried)))
    .orderBy(asc(schema.boards.createdAt))
    .limit(BACKFILL_BATCH);
  let started = 0;
  for (const b of due) {
    if (Date.now() >= end) break;
    try {
      if (await serial(b.id, () => backfillOne(b.id, now))) started++;
    } catch (error) {
      console.error(`[ductmap] Starting board ${b.id}'s trial failed:`, messageOf(error));
    }
  }
  return started;
}

async function backfillOne(boardId: string, now: Date): Promise<boolean> {
  const trialEndsAt = new Date(now.getTime() + TRIAL_DAYS * 86_400_000);
  const started = await locked(boardId, async (tx) => {
    // Deleting a board takes this lock before the delete, so a board found here stays until this commits.
    const [board] = await tx.select({ name: schema.boards.name }).from(schema.boards).where(eq(schema.boards.id, boardId));
    if (!board) return false;
    const [row] = await tx
      .insert(schema.boardBilling)
      .values({ boardId, trialEndsAt })
      .onConflictDoUpdate({ target: schema.boardBilling.boardId, set: { trialEndsAt }, setWhere: neverTried })
      .returning({ boardId: schema.boardBilling.boardId });
    if (!row) return false;
    await syncPlan(boardId, now, tx);
    const mail = trialStartedEmail({ board: board.name, days: TRIAL_DAYS, endsOn: trialEndsAt, founding: foundingOpen(), url: settingsUrl() });
    const owners = await ownerEmails(boardId, tx);
    await enqueue(
      owners.map((o) => ({ ...mail, to: o.email, kind: "trial", boardId })),
      tx,
    );
    return true;
  });
  if (started) expire(boardId);
  return started;
}

async function remindTrials(now: Date): Promise<number> {
  const due = await db
    .select({ id: schema.boards.id, name: schema.boards.name, endsAt: schema.boardBilling.trialEndsAt })
    .from(schema.boards)
    .innerJoin(schema.boardBilling, eq(schema.boardBilling.boardId, schema.boards.id))
    .where(
      and(
        eq(schema.boardBilling.comped, false),
        isNull(schema.boardBilling.trialRemindedAt),
        gt(schema.boardBilling.trialEndsAt, now),
        lte(schema.boardBilling.trialEndsAt, new Date(now.getTime() + 3 * 86_400_000)),
        notPaying,
      ),
    );
  let sent = 0;
  for (const b of due) {
    // Claimed first, so two cron runs at once send it once.
    const claimed = await db
      .update(schema.boardBilling)
      .set({ trialRemindedAt: now })
      .where(and(eq(schema.boardBilling.boardId, b.id), isNull(schema.boardBilling.trialRemindedAt)))
      .returning({ id: schema.boardBilling.boardId });
    if (!claimed.length) continue;
    const owners = await ownerEmails(b.id);
    const mail = trialEndingEmail({ board: b.name, days: trialDaysLeft(b.endsAt, now), endsOn: b.endsAt!, url: settingsUrl() });
    sent += await enqueue(owners.map((o) => ({ ...mail, to: o.email, kind: "trial", boardId: b.id })));
  }
  return sent;
}

/* ---------- Deleting a board ---------- */

/**
 * First step of deleting a cloud board, in the delete's transaction: takes the board's billing lock and its row
 * (FOR UPDATE), so no webhook or checkout return writes to it meanwhile, and returns its billing row. Gives up after
 * 5 seconds with a sentence to retry.
 */
export async function lockBilling(tx: Tx, boardId: string): Promise<Row | null> {
  try {
    await tx.execute(sql`set local lock_timeout = '5s'`);
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`billing:${boardId}`}))`);
    await tx.execute(sql`select 1 from ${schema.boards} where ${schema.boards.id} = ${boardId} for update`);
  } catch (error) {
    if (codeOf(error) === "55P03") throw new BillingError("The board is busy with a payment right now. Try deleting it again in a minute.");
    throw error;
  }
  return rowOf(boardId, tx);
}

/** All of `endBilling`'s Stripe calls fit in this, so the board's lock and the delete's transaction are let go soon. */
const DELETE_BUDGET = 15_000;

/**
 * Stops a deleted board's billing, inside the delete's transaction (after `lockBilling` and the delete), and records
 * its tombstone. No refunds: the delete dialog says unused time isn't refunded. Returns the subscriptions to close once
 * the delete has committed (`closeAfterDelete`).
 *
 * Nothing that can't be undone happens before the commit, except expiring the customer's open checkouts (this
 * deployment's and unnamed ones), which a board that stays loses nothing by. If the customer has another paying
 * subscription than the board's own, a payment is still being sorted out, and the delete is refused. Every other live
 * subscription that's ours or unnamed is written down to close (`billing_closures`, kind `deleted`) in the same
 * transaction: cancelled and its open invoices voided after the commit, and by the sweep if that fails. So a delete that
 * rolls back leaves every subscription as it was, and one that commits can't lose a cancel. Another deployment's
 * subscriptions are left alone. All Stripe calls here fit in `DELETE_BUDGET`, or the delete is refused.
 */
export async function endBilling(tx: Tx, boardId: string, row: Row | null, now = new Date(), budgetMs = DELETE_BUDGET): Promise<string[]> {
  const customer = row?.stripeCustomerId;
  const closing: Stripe.Subscription[] = [];
  if (customer && !process.env.STRIPE_SECRET_KEY) {
    if (isLive(row!.status)) throw new BillingError("This board has a subscription, and billing isn’t set up to cancel it.");
  } else if (customer) {
    const end = Date.now() + budgetMs;
    try {
      await expireOpenCheckouts(customer, end);
      for await (const sub of stripe().subscriptions.list({ customer, status: "all", limit: 100 }, underLock(end))) {
        if (Date.now() >= end) throw new Error("Stripe took too long.");
        if (!isLive(sub.status) || originOf(sub.metadata) === "other") continue;
        if (isPaying(sub.status) && sub.id !== row!.stripeSubscriptionId) {
          throw new BillingError("A payment on this board is still settling, so it wasn’t deleted. Try again in a few minutes.");
        }
        closing.push(sub);
      }
    } catch (error) {
      if (error instanceof BillingError) throw error;
      console.error("[ductmap] Stopping a deleted board's billing failed:", messageOf(error));
      throw new BillingError("Stripe couldn’t be reached to cancel this board’s subscription, so the board wasn’t deleted. Try again in a minute.");
    }
    for (const sub of closing) {
      await writeClosure(tx, boardId, { do: "close", sub: sub.id, kind: "deleted", since: new Date(sub.created * 1000), settled: false }, now);
    }
  }
  await tx.insert(schema.deletedBoards).values({ boardId, stripeCustomerId: customer }).onConflictDoNothing();
  return closing.map((s) => s.id);
}
