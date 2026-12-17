import "server-only";
import type Stripe from "stripe";
import { and, asc, eq, gt, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { isLive, isPaying } from "@/lib/billing";
import { CLOSE_SKEW, paidSince } from "@/lib/billing-rules";
import { alert, alertIfKeyRefused, billingOn, fetchSub, idOf, isMissing, messageOf, originOf, processSub, rowOf, stripe, unrefunded } from "./billing";

/**
 * The daily check: what's in Stripe against what's in the database, whatever events came or didn't. It only raises
 * alerts (each once, by its key) and re-fetches what's out of date: a stored subscription whose status moved on, or a
 * paying one no event told the board about; it never cancels or refunds anything itself.
 *
 * Each board with a Stripe customer is looked at once a day, and each deleted one for 90 days. Run on each pass of the
 * background jobs: a small batch, longest unseen first, until the time budget is used up. A look that fails raises one
 * alert a day (`check_failed`), and that board is looked at again the next day.
 */
const DAY = 86_400_000;
const BATCH = 20;
const WATCH_DAYS = 90;

type Closure = typeof schema.billingClosures.$inferSelect;

export async function reconcileBilling(now = new Date(), budgetMs = 20_000): Promise<number> {
  if (!billingOn()) return 0;
  const end = Date.now() + budgetMs;
  const dayAgo = new Date(now.getTime() - DAY);
  await overdueClosures(now);
  const { boardBilling: b, deletedBoards: d } = schema;
  const live = await db
    .select()
    .from(b)
    .where(and(isNotNull(b.stripeCustomerId), or(isNull(b.reconciledAt), lt(b.reconciledAt, dayAgo))))
    .orderBy(sql`${b.reconciledAt} asc nulls first`)
    .limit(BATCH);
  const deleted = await db
    .select()
    .from(d)
    .where(
      and(
        isNotNull(d.stripeCustomerId),
        gt(d.deletedAt, new Date(now.getTime() - WATCH_DAYS * DAY)),
        or(isNull(d.reconciledAt), lt(d.reconciledAt, dayAgo)),
      ),
    )
    .orderBy(sql`${d.reconciledAt} asc nulls first`)
    .limit(BATCH);
  // `updatedAt` says when the row was last in step with Stripe, so looking doesn't move it.
  const work = [
    ...live.map((row) => ({
      id: row.boardId,
      check: () => checkBoard(row.boardId, now),
      seen: () =>
        db
          .update(b)
          .set({ reconciledAt: now, updatedAt: sql`${b.updatedAt}` })
          .where(eq(b.boardId, row.boardId)),
    })),
    ...deleted.map((row) => ({
      id: row.boardId,
      check: () => checkDeleted(row),
      seen: () => db.update(d).set({ reconciledAt: now }).where(eq(d.boardId, row.boardId)),
    })),
  ];
  let looked = 0;
  const failed: string[] = [];
  for (const w of work) {
    if (Date.now() >= end) break;
    try {
      await w.check();
      looked++;
    } catch (error) {
      console.error(`[ductmap] Checking board ${w.id} with Stripe failed:`, messageOf(error));
      if (await alertIfKeyRefused(error, now)) break;
      failed.push(`board ${w.id}: ${messageOf(error)}`);
    }
    // Seen even if it failed, so one that always fails doesn't hold up the others; it's looked at again tomorrow.
    await w.seen();
  }
  if (failed.length) {
    const detail = `The daily check against Stripe failed for ${failed.length === 1 ? "a board" : `${failed.length} boards`}; each is looked at again tomorrow. ${failed.slice(0, 5).join("; ")}`;
    await alert({ key: `check_failed:${now.toISOString().slice(0, 10)}`, reason: "check_failed" }, detail);
  }
  return looked;
}

/** Subscriptions still not closed three hours after it was decided: two or three of the hourly runs' retries. */
async function overdueClosures(now: Date) {
  const c = schema.billingClosures;
  const late = await db
    .select()
    .from(c)
    .where(and(isNull(c.doneAt), lt(c.armedAt, new Date(now.getTime() - 3 * 3600_000))))
    .orderBy(asc(c.armedAt))
    .limit(BATCH);
  for (const x of late) {
    const detail = `Subscription ${x.subscriptionId} was to be closed (${x.kind}) at ${x.armedAt.toISOString()} and still isn't. Last error: ${x.lastError ?? "none"}.`;
    await alert(
      { key: `closure_overdue:${x.subscriptionId}:${x.version}`, reason: "closure_overdue", boardId: x.boardId, subscriptionId: x.subscriptionId },
      detail,
    );
  }
}

/** A customer's subscriptions that are this deployment's or nobody's, as Stripe has them now. */
async function subscriptionsOf(customer: string): Promise<Stripe.Subscription[]> {
  const subs: Stripe.Subscription[] = [];
  for await (const s of stripe().subscriptions.list({ customer, status: "all", limit: 100 })) if (originOf(s.metadata) !== "other") subs.push(s);
  return subs;
}

/** Of these subscriptions, the ones ever closed (`billing_closures`), and of those the ones still being closed. */
async function closuresOf(subs: Stripe.Subscription[]): Promise<{ closed: Set<string>; busy: Set<string> }> {
  if (!subs.length) return { closed: new Set(), busy: new Set() };
  const c = schema.billingClosures;
  const rows = await db
    .select({ id: c.subscriptionId, doneAt: c.doneAt })
    .from(c)
    .where(
      inArray(
        c.subscriptionId,
        subs.map((s) => s.id),
      ),
    );
  return { closed: new Set(rows.map((x) => x.id)), busy: new Set(rows.filter((x) => !x.doneAt).map((x) => x.id)) };
}

/** A checkout finishes in a few minutes; until its webhook (or the return page) has landed, its subscription is new. */
const SETTLING = 10 * 60_000;

/**
 * A board here: at most one live subscription, and it's the board's own; the stored status agrees with Stripe's; and
 * nothing was paid on one of its closed subscriptions that no event told about. The row is read again here, as the
 * batch was read up to a run's length ago.
 */
async function checkBoard(boardId: string, now: Date) {
  const row = await rowOf(boardId);
  if (!row?.stripeCustomerId) return;
  const stored = row.stripeSubscriptionId;
  const subs = await subscriptionsOf(row.stripeCustomerId);
  const { closed, busy } = await closuresOf(subs);
  await paidAfterClosing(
    boardId,
    now,
    new Set(subs.map((s) => s.id)),
  );
  // Not ones being closed (`overdueClosures` watches those), nor a first payment under way, which ends by itself in a
  // day, nor a checkout that has only just finished, whose events may not have landed yet.
  const live = subs.filter(
    (s) => isLive(s.status) && s.status !== "incomplete" && !busy.has(s.id) && (s.id === stored || now.getTime() - s.created * 1000 >= SETTLING),
  );
  if (live.length > 1) {
    const ids = live.map((s) => s.id).sort();
    const detail = `Board ${boardId}'s customer ${row.stripeCustomerId} has ${ids.length} live subscriptions: ${ids.join(", ")}.`;
    await alert({ key: `multiple_live:${ids.join(":")}`, reason: "multiple_live", boardId }, detail);
  } else if (live.length === 1 && live[0].id !== stored && !closed.has(live[0].id)) {
    // The one live subscription isn't the board's own: an event was missed, and the customer may be paying for Free.
    // One that was closed before isn't: its closure's alert (`close_failed`, `closure_overdue`) is a person's to settle.
    const s = live[0];
    const pays = isPaying(s.status);
    const detail =
      `Board ${boardId}'s customer has a live subscription ${s.id} (${s.status}) that isn't the board's own${stored ? ` (${stored})` : ""}. ` +
      (pays ? "It pays, so it was put through the rules as its webhook would have been." : "It doesn't pay, so it was left as it is.");
    await alert({ key: `untracked_live:${s.id}`, reason: "untracked_live", boardId, subscriptionId: s.id }, detail);
    if (pays) {
      // The same locked path as a webhook. The board's row may change, so its status is looked at again tomorrow.
      await processSub(s.id, undefined, now);
      return;
    }
  }

  if (!stored) return;
  const actual = (subs.find((s) => s.id === stored) ?? (await fetchSub(stored)))?.status ?? "canceled";
  const b = schema.boardBilling;
  const since = actual === row.status ? null : (row.mismatchSince ?? now);
  if (since?.getTime() !== row.mismatchSince?.getTime())
    await db
      .update(b)
      .set({ mismatchSince: since, updatedAt: sql`${b.updatedAt}` })
      .where(eq(b.boardId, boardId));
  if (!since) return;
  if (since.getTime() <= now.getTime() - DAY) {
    const detail = `Board ${boardId} has its subscription ${stored} as ${row.status}; Stripe has had it as ${actual} for over a day.`;
    await alert({ key: `mismatch:${stored}:${row.status}:${actual}`, reason: "status_mismatch", boardId, subscriptionId: stored }, detail);
  }
  // Fetching it again puts the row right; if that fails, tomorrow's look finds it still wrong and alerts.
  await processSub(stored, undefined, now);
  await db
    .update(b)
    .set({ mismatchSince: null, updatedAt: sql`${b.updatedAt}` })
    .where(eq(b.boardId, boardId));
}

/**
 * Payments on the board's subscriptions closed in the last 90 days that the webhook never saw (a lost `invoice.paid`),
 * and that nobody refunded since: on a duplicate, one paid after its last round of refunds; on any other, one from about
 * when it was closed on, which is the webhook's `paid_after_supersede` (the same key, so it's raised once). Only
 * subscriptions of this customer's that are this deployment's or nobody's (`ours`) are looked at.
 */
async function paidAfterClosing(boardId: string, now: Date, ours: Set<string>) {
  const c = schema.billingClosures;
  const closed = await db
    .select()
    .from(c)
    .where(and(eq(c.boardId, boardId), gt(c.createdAt, new Date(now.getTime() - WATCH_DAYS * DAY))));
  for (const x of closed) {
    // A duplicate still being closed refunds whatever was paid when it's done.
    if (!ours.has(x.subscriptionId) || (x.kind === "duplicate" && !x.doneAt)) continue;
    const from = x.kind === "duplicate" ? x.doneAt! : new Date(x.createdAt.getTime() - CLOSE_SKEW);
    for (const i of await paidInvoices(x.subscriptionId)) {
      const paidAt = new Date((i.status_transitions.paid_at ?? i.created) * 1000);
      // Stripe stamps whole seconds, so a payment the last round refunded can look as late as it: what counts is whether
      // the money is still with us.
      if (!i.amount_paid || !paidSince(paidAt, from) || (await unrefunded(i.id!)) === 0) continue;
      await alert(...late(x, i));
    }
  }
}

function late(x: Closure, i: Stripe.Invoice): Parameters<typeof alert> {
  const about = { boardId: x.boardId, subscriptionId: x.subscriptionId, invoiceId: i.id, amount: i.amount_paid, currency: i.currency };
  if (x.kind === "duplicate") {
    const detail = `Invoice ${i.id} of subscription ${x.subscriptionId}, a duplicate, was paid after its refunds were done, and no event said so. Check that it was refunded.`;
    return [{ key: `duplicate_paid_late:${i.id}`, reason: "duplicate_paid_late", ...about }, detail];
  }
  const detail = `Invoice ${i.id} of subscription ${x.subscriptionId} (board ${x.boardId}) was paid after another one took its place. It wasn't refunded.`;
  return [{ key: `paid_after_supersede:${i.id}`, reason: "paid_after_supersede", ...about }, detail];
}

async function paidInvoices(subscription: string): Promise<Stripe.Invoice[]> {
  const out: Stripe.Invoice[] = [];
  try {
    for await (const i of stripe().invoices.list({ subscription, status: "paid", limit: 100 })) out.push(i);
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
  return out;
}

/** A deleted board: nothing live, and nothing paid since. */
async function checkDeleted(row: typeof schema.deletedBoards.$inferSelect) {
  const { boardId, deletedAt } = row;
  const customer = row.stripeCustomerId!;
  const subs = await subscriptionsOf(customer);
  const { busy } = await closuresOf(subs);
  const ours = new Set(subs.map((s) => s.id));
  // Not ones being closed after the delete: `overdueClosures` watches those.
  for (const s of subs) {
    if (!isLive(s.status) || busy.has(s.id)) continue;
    const detail = `Subscription ${s.id} (${s.status}) is live, and its board ${boardId} was deleted on ${deletedAt.toISOString()}.`;
    await alert({ key: `live_after_delete:${s.id}`, reason: "live_after_delete", boardId, subscriptionId: s.id }, detail);
  }
  for await (const i of stripe().invoices.list({ customer, status: "paid", limit: 100 })) {
    const sub = idOf(i.parent?.subscription_details?.subscription);
    const paidAt = new Date((i.status_transitions.paid_at ?? i.created) * 1000);
    if (!i.amount_paid || !paidSince(paidAt, deletedAt) || (sub && !ours.has(sub))) continue;
    const detail = `Invoice ${i.id} was paid after its board ${boardId} was deleted. It wasn't refunded.`;
    // The same key as the webhook's alert for it.
    await alert(
      {
        key: `paid_after_delete:${i.id}`,
        reason: "paid_after_delete",
        boardId,
        subscriptionId: sub,
        invoiceId: i.id,
        amount: i.amount_paid,
        currency: i.currency,
      },
      detail,
    );
  }
}
