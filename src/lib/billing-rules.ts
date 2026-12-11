/**
 * Ductmap Cloud's billing policy as one pure function. `decide` is handed everything as it is now (the board's
 * billing row, or the fact that the board was deleted; a fresh copy of the subscription from Stripe and of the one
 * the board holds; what was decided about the subscription before; the invoice for `invoice.paid`) and returns what to
 * do. src/lib/server/billing.ts carries it out.
 *
 *                       ┌───────────── nothing stored, or the stored one isn't live
 *                       │              (or is live but doesn't pay, and the newcomer is active or trialing)
 *   new subscription ───┤
 *                       ├─ ours, newer than a stored one that pays ───────────────────▶ CLOSED: duplicate
 *                       └─ ours, older, incomplete, and the stored one pays ──────────▶ CLOSED: superseded
 *                       │
 *                       ▼
 *                    STORED ──── ended or stopped paying, and replaced ───────────────▶ CLOSED: superseded
 *        (the board's own; its     a checkout from the same day, older and paying ────▶ CLOSED: duplicate
 *         status is kept fresh;    its board is deleted ──────────────────────────────▶ cancelled, no refund
 *         paid after it ended: alert)
 *
 *   CLOSED: duplicate    cancelled, open invoices voided; every payment since its creation refunded, later ones too
 *   CLOSED: superseded   cancelled, open invoices voided; never refunded, a payment from about then on raises an alert
 *   CLOSED: deleted      its board was deleted (written by the delete, not here): cancelled, open invoices voided
 *   after its board's delete: ours are cancelled if still live, and a payment raises an alert
 *
 * Anything that moves money is decided once and written down (`billing_closures`, in the same transaction as the
 * decision). CLOSED is final: it's read back as `closure`, never worked out again from state that has moved on since.
 *
 * Subscriptions with no deployment's name (made by hand) are never closed or refunded here; deleting their board cancels
 * them, and so does a full refund of their latest payment (the webhook's charge.refunded, outside these rules). Another deployment's are never touched and never stored. Where the rules don't say, they raise an alert.
 */
import { isLive, pastDueStamp, subscriptionPays } from "./billing";

/** Who made a subscription: this deployment (`ours`), nobody we know (`unnamed`, by hand), or another deployment. */
export type Origin = "ours" | "unnamed" | "other";

/** A subscription as Stripe has it now, reduced to what the rules read. */
export type Sub = {
  id: string;
  status: string;
  /** Milliseconds. */
  created: number;
  origin: Origin;
  customer: string | null;
  price: string | null;
  periodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
  /** When it ended (cancelled or expired), if it has. */
  endedAt?: Date | null;
};
/** A subscription Stripe doesn't have (deleted with its customer): it counts as cancelled. */
export type Missing = { id: string; missing: true };

export type Board =
  { kind: "live"; row: { stripeSubscriptionId: string | null; pastDueSince: Date | null } | null } | { kind: "deleted"; deletedAt: Date } | { kind: "unknown" };

/** `deleted` is never decided here: deleting a board writes it (src/lib/server/billing.ts → `endBilling`). */
export type Kind = "duplicate" | "superseded" | "deleted";
export type PaidInvoice = { id: string; paidAt: Date; amount: number; currency: string };

export type Input = {
  now: Date;
  board: Board;
  sub: Sub | Missing;
  /** The board's stored subscription, fetched fresh, when it isn't `sub`. */
  stored?: Sub | Missing;
  /** An earlier decision to close `sub` (its `billing_closures` row). */
  closure?: { kind: Kind; at: Date } | null;
  invoice?: PaidInvoice;
};

/** What the board's row stores about its subscription. Fields left out keep their value. */
export type State = {
  stripeSubscriptionId: string;
  status: string;
  pastDueSince: Date | null;
  stripeCustomerId?: string | null;
  price?: string | null;
  currentPeriodEnd?: Date | null;
  cancelAtPeriodEnd?: boolean;
};

export type Effect =
  | { do: "store"; state: State }
  /**
   * Close a subscription for good: write it down, then cancel it, and refund (duplicate) or void (superseded). `settled`
   * when it has ended already and only has to be remembered.
   */
  | { do: "close"; sub: string; kind: Kind; since: Date; settled: boolean }
  | { do: "cancel"; sub: string }
  | { do: "alert"; reason: "paid_after_delete" | "paid_after_supersede" | "paid_after_cancel"; sub: string; invoice: PaidInvoice }
  | { do: "alert"; reason: "two_paying"; sub: string; stored: string }
  | { do: "ignore"; why: string };

const ignore = (why: string): Effect[] => [{ do: "ignore", why }];
const missing = (x: Sub | Missing): x is Missing => "missing" in x;
const newer = (a: Sub, b: Sub) => a.created > b.created || (a.created === b.created && a.id > b.id);
/** A newcomer's payments are good. Past due isn't: whether it gets a grace is only known for the stored one. */
const inGoodStanding = (sub: Sub) => sub.status === "active" || sub.status === "trialing";
/** Stripe counts in whole seconds: a payment in the same second as `at` counts as after it, so it's never missed. */
export const paidSince = (paidAt: Date, at: Date) => Math.floor(paidAt.getTime() / 1000) >= Math.floor(at.getTime() / 1000);
/**
 * A payment this long before a subscription was closed still counts as after it: Stripe's clock and ours differ a
 * little, and a payment can land between fetching the subscription and writing the decision. Closing one that doesn't
 * pay is the point of superseding, so a real payment that close to it is news either way.
 */
export const CLOSE_SKEW = 3600_000;
/** Checkout sessions last a day at most, so two that overlapped made their subscriptions within a day of each other. */
const SAME_CHECKOUT = 86_400_000;

function stateOf(sub: Sub, pastDueSince: Date | null, now: Date): State {
  return {
    stripeSubscriptionId: sub.id,
    stripeCustomerId: sub.customer,
    status: sub.status,
    price: sub.price,
    currentPeriodEnd: sub.periodEnd,
    cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
    pastDueSince: pastDueStamp(sub.status, pastDueSince, now),
  };
}

const close = (sub: Sub, kind: Kind): Effect => ({
  do: "close",
  sub: sub.id,
  kind,
  since: new Date(sub.created),
  settled: kind === "superseded" && !isLive(sub.status),
});

export function decide({ now, board, sub, stored, closure, invoice }: Input): Effect[] {
  if (board.kind === "unknown") return ignore("no board here has it");
  const paid = invoice && invoice.amount > 0 ? invoice : null;

  if (board.kind === "deleted") {
    if (missing(sub)) return ignore("gone from Stripe");
    if (sub.origin === "other") return ignore("another deployment's");
    const out: Effect[] = [];
    // The alert first, so a cancel that fails can't hold it up.
    if (paid && paidSince(paid.paidAt, board.deletedAt)) out.push({ do: "alert", reason: "paid_after_delete", sub: sub.id, invoice: paid });
    if (sub.origin === "ours" && isLive(sub.status)) out.push({ do: "cancel", sub: sub.id });
    return out.length ? out : ignore("its board was deleted, and there's nothing left to do");
  }

  const row = board.row;
  if (missing(sub)) {
    return row?.stripeSubscriptionId === sub.id
      ? [{ do: "store", state: { stripeSubscriptionId: sub.id, status: "canceled", pastDueSince: null } }]
      : ignore("gone from Stripe");
  }
  if (sub.id === row?.stripeSubscriptionId) {
    const state: Effect = { do: "store", state: stateOf(sub, row.pastDueSince, now) };
    // Money on the board's own after it ended (a renewal link paid late, say) isn't silent: a person refunds it.
    const late = paid && !isLive(sub.status) && (!sub.endedAt || paidSince(paid.paidAt, sub.endedAt));
    return late ? [{ do: "alert", reason: "paid_after_cancel", sub: sub.id, invoice: paid }, state] : [state];
  }
  if (sub.origin === "other") return ignore("another deployment's");

  if (closure) {
    const out: Effect[] = [];
    // Money on a closed one that isn't refunded is never silent: a duplicate's is refunded, anything else's is an alert.
    if (closure.kind !== "duplicate" && paid && paidSince(paid.paidAt, new Date(closure.at.getTime() - CLOSE_SKEW))) {
      out.push({ do: "alert", reason: "paid_after_supersede", sub: sub.id, invoice: paid });
    }
    if (isLive(sub.status) || (closure.kind === "duplicate" && paid)) out.push(close(sub, closure.kind));
    return out.length ? out : ignore(`closed already (${closure.kind})`);
  }

  const prev = stored && !missing(stored) ? stored : null;
  if (prev && subscriptionPays({ status: prev.status, pastDueSince: row?.pastDueSince ?? null }, now)) {
    if (sub.origin !== "ours") return ignore("made by hand, and the board already pays");
    if (newer(sub, prev)) return [close(sub, "duplicate")];
    if (sub.status === "incomplete") return [close(sub, "superseded")];
    if (!inGoodStanding(sub)) return ignore("older than the board's subscription, which pays");
    // Two paying. If they're from checkouts that overlapped, the newer one was stored first by chance: the older one
    // takes its place. Otherwise there's no telling what happened, and a person has to look.
    if (prev.origin === "ours" && prev.created - sub.created <= SAME_CHECKOUT)
      return [close(prev, "duplicate"), { do: "store", state: stateOf(sub, null, now) }];
    return [{ do: "alert", reason: "two_paying", sub: sub.id, stored: prev.id }];
  }

  // Nothing pays for the board. A newcomer takes over when it pays, or when there's nothing live it would replace.
  if (prev && !inGoodStanding(sub) && (isLive(prev.status) || !newer(sub, prev))) return ignore("doesn't pay, and wouldn't replace anything");
  // The one it replaces was the board's own: closed as superseded even if it has ended, so it's never taken for a
  // duplicate later and refunded.
  return [...(prev?.origin === "ours" ? [close(prev, "superseded")] : []), { do: "store", state: stateOf(sub, null, now) }];
}
