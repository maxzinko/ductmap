/**
 * Ductmap Cloud's plans, worked out from a board's billing row (`board_billing`). Pure, so it's easy to test; the
 * rules for Stripe's subscriptions are src/lib/billing-rules.ts, and the Stripe side is src/lib/server/billing.ts.
 */

export type Plan = "self" | "free" | "paid";
export type Period = "monthly" | "yearly";

/** The four Stripe prices, by lookup key: the regular price and the founding one, monthly and yearly. */
export const PRICE_KEYS = ["paid_monthly", "paid_yearly", "founding_monthly", "founding_yearly"] as const;
export type PriceKey = (typeof PRICE_KEYS)[number];

export const priceKey = (period: Period, founding: boolean): PriceKey => `${founding ? "founding" : "paid"}_${period}`;

/** What a stored lookup key says: the period and whether it's the founding price. Unknown keys read as null. */
export function readPriceKey(key: string | null | undefined): { period: Period; founding: boolean } | null {
  if (!key || !(PRICE_KEYS as readonly string[]).includes(key)) return null;
  const [kind, period] = key.split("_") as ["paid" | "founding", Period];
  return { period, founding: kind === "founding" };
}

/**
 * Subscription statuses that keep Pro on. `past_due` is the grace while Stripe retries a failed payment, capped at
 * `PAST_DUE_GRACE_DAYS` from when it first turned past due (`pastDueSince`; not the period's end, which Stripe has
 * already moved on by then). If Stripe never turns it `unpaid` or `canceled`, or the webhook is missed, the board
 * still goes back to Free.
 */
const PAYING = new Set(["active", "trialing", "past_due"]);
export const PAST_DUE_GRACE_DAYS = 14;

export const isPaying = (status: string | null | undefined) => !!status && PAYING.has(status);

/**
 * Whether a stored subscription keeps a board on Pro right now: a paying status, and past_due only within its grace.
 * A past_due subscription not yet stamped (`pastDueSince` missing) counts from now, so it still gets its full grace.
 */
export function subscriptionPays(sub: { status: string | null; pastDueSince?: Date | null }, now = new Date()) {
  if (!isPaying(sub.status)) return false;
  if (sub.status !== "past_due" || !sub.pastDueSince) return true;
  return now.getTime() < sub.pastDueSince.getTime() + PAST_DUE_GRACE_DAYS * 86_400_000;
}

/** When a subscription has been past due since, given the stored stamp: kept while it stays past due, cleared after. */
export const pastDueStamp = (status: string, stored: Date | null | undefined, now: Date) => (status === "past_due" ? (stored ?? now) : null);

export type BillingState = {
  comped: boolean;
  trialEndsAt: Date | null;
  status: string | null;
  pastDueSince?: Date | null;
};

/** The plan a board is on right now. Self-hosted boards are always `self`; a cloud board without a row is Free. */
export function effectivePlan(mode: "self" | "cloud", billing: BillingState | null | undefined, now = new Date()): Plan {
  if (mode === "self") return "self";
  if (!billing) return "free";
  if (billing.comped || subscriptionPays(billing, now)) return "paid";
  if (billing.trialEndsAt && billing.trialEndsAt.getTime() > now.getTime()) return "paid";
  return "free";
}

/** Statuses Stripe can still charge on: a subscription to cancel before it's let go. */
const LIVE = new Set(["active", "trialing", "past_due", "unpaid", "incomplete", "paused"]);
export const isLive = (status: string | null | undefined) => !!status && LIVE.has(status);

/** Whole days left in a trial, rounded up (so the last day says 1), or 0 once it's over. */
export function trialDaysLeft(trialEndsAt: Date | null | undefined, now = new Date()) {
  if (!trialEndsAt) return 0;
  return Math.max(0, Math.ceil((trialEndsAt.getTime() - now.getTime()) / 86_400_000));
}

/**
 * Upgrading during the trial keeps the days left: the subscription's first payment waits for the trial's end. Stripe
 * wants a trial end at least two days ahead, so closer than that the first payment is now. Returns the date or null.
 * Settings shows this answer and hands it back to checkout, which refuses (asks for a reload) if it changed since.
 */
export function deferredUntil(trialEndsAt: Date | null | undefined, now = new Date()): Date | null {
  return trialEndsAt && trialEndsAt.getTime() - now.getTime() > 2.1 * 86_400_000 ? trialEndsAt : null;
}
