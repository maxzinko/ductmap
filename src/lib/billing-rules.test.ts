import { describe, expect, it } from "vitest";
import { decide, paidSince, type Board, type Effect, type Input, type PaidInvoice, type Sub } from "./billing-rules";

const DAY = 86_400_000;
const now = new Date("2026-11-26T12:00:00Z");
const at = (days: number) => new Date(now.getTime() + days * DAY);

/** A subscription as Stripe has it now: ours and active unless said otherwise, made `age` days ago. */
const sub = (id: string, over: Partial<Sub> & { age?: number } = {}): Sub => {
  const { age, ...rest } = over;
  return {
    id,
    status: "active",
    created: at(-(age ?? 30)).getTime(),
    origin: "ours",
    customer: "cus_1",
    price: "paid_monthly",
    periodEnd: at(10),
    cancelAtPeriodEnd: false,
    ...rest,
  };
};
const gone = (id: string) => ({ id, missing: true as const });
const board = (stored: string | null, pastDueSince: Date | null = null): Board => ({ kind: "live", row: { stripeSubscriptionId: stored, pastDueSince } });
const deleted = (daysAgo: number): Board => ({ kind: "deleted", deletedAt: at(-daysAgo) });
const paid = (id: string, daysAgo: number, amount = 1200): PaidInvoice => ({ id, paidAt: at(-daysAgo), amount, currency: "usd" });
const closed = (kind: "duplicate" | "superseded", daysAgo: number) => ({ kind, at: at(-daysAgo) });

/** Effects as short strings, so a table reads like the policy. */
const brief = (effects: Effect[]) =>
  effects.map((e) => {
    switch (e.do) {
      case "store":
        return `store ${e.state.stripeSubscriptionId} ${e.state.status}`;
      case "close":
        return `${e.kind} ${e.sub}${e.settled ? " (ended)" : ""}`;
      case "cancel":
        return `cancel ${e.sub}`;
      case "alert":
        return e.reason === "two_paying" ? `alert two_paying ${e.sub} ${e.stored}` : `alert ${e.reason} ${e.invoice.id}`;
      case "ignore":
        return "ignore";
    }
  });

const run = (x: Omit<Input, "now">) => brief(decide({ now, ...x }));

// [what, input, effects]
// prettier-ignore
const cases: [string, Omit<Input, "now">, string[]][] = [
  // The board's own subscription.
  ["stores the first subscription of a board with none", { board: board(null), sub: sub("a") }, ["store a active"]],
  ["stores the first one of a board with no billing row", { board: { kind: "live", row: null }, sub: sub("a") }, ["store a active"]],
  ["stores the first one even before it pays", { board: board(null), sub: sub("a", { status: "incomplete" }) }, ["store a incomplete"]],
  ["stores a hand-made first one", { board: board(null), sub: sub("a", { origin: "unnamed" }) }, ["store a active"]],
  ["never stores another deployment's", { board: board(null), sub: sub("a", { origin: "other" }) }, ["ignore"]],
  ["keeps the stored one up to date, whatever it does", { board: board("a"), sub: sub("a", { status: "canceled" }) }, ["store a canceled"]],
  ["keeps the stored one up to date even if another deployment made it", { board: board("a"), sub: sub("a", { origin: "other", status: "past_due" }) }, ["store a past_due"]],
  ["counts the stored one as cancelled once Stripe no longer has it", { board: board("a"), sub: gone("a") }, ["store a canceled"]],
  ["alerts on a payment on the stored one after it ended, and still stores it", { board: board("a"), sub: sub("a", { status: "canceled", endedAt: at(-1) }), invoice: paid("in_late", 0) }, ["alert paid_after_cancel in_late", "store a canceled"]],
  ["… in the same second too", { board: board("a"), sub: sub("a", { status: "canceled", endedAt: at(-1) }), invoice: paid("in_late", 1) }, ["alert paid_after_cancel in_late", "store a canceled"]],
  ["… and when it isn't known when it ended", { board: board("a"), sub: sub("a", { status: "incomplete_expired" }), invoice: paid("in_late", 0) }, ["alert paid_after_cancel in_late", "store a incomplete_expired"]],
  ["… but not on one paid before it ended", { board: board("a"), sub: sub("a", { status: "canceled", endedAt: at(-1) }), invoice: paid("in_old", 2) }, ["store a canceled"]],
  ["… nor on a $0 invoice", { board: board("a"), sub: sub("a", { status: "canceled", endedAt: at(-1) }), invoice: paid("in_0", 0, 0) }, ["store a canceled"]],
  ["… nor on a live one", { board: board("a"), sub: sub("a", { status: "past_due" }), invoice: paid("in_now", 0) }, ["store a past_due"]],
  ["ignores one Stripe no longer has that isn't stored", { board: board("a"), sub: gone("b"), stored: sub("a") }, ["ignore"]],
  ["ignores one for a board this database never had", { board: { kind: "unknown" }, sub: sub("a"), invoice: paid("in_x", 0) }, ["ignore"]],

  // Duplicates: ours, newer than the stored one, while it pays.
  ["closes a newer one of ours while the stored one is active", { board: board("a"), stored: sub("a"), sub: sub("b", { age: 1 }) }, ["duplicate b"]],
  ["… trialing", { board: board("a"), stored: sub("a", { status: "trialing" }), sub: sub("b", { age: 1 }) }, ["duplicate b"]],
  ["… past due within its grace", { board: board("a", at(-13.9)), stored: sub("a", { status: "past_due" }), sub: sub("b", { age: 1 }) }, ["duplicate b"]],
  ["… past due and not stamped yet", { board: board("a"), stored: sub("a", { status: "past_due" }), sub: sub("b", { age: 1 }) }, ["duplicate b"]],
  ["closes a newer one that hasn't paid yet", { board: board("a"), stored: sub("a"), sub: sub("b", { age: 1, status: "incomplete" }) }, ["duplicate b"]],
  ["closes a newer one that's cancelled before it was first seen", { board: board("a"), stored: sub("a"), sub: sub("b", { age: 1, status: "canceled" }) }, ["duplicate b"]],
  ["settles a tie in creation time by id", { board: board("a"), stored: sub("a", { age: 1 }), sub: sub("b", { age: 1 }) }, ["duplicate b"]],
  ["leaves a newer hand-made one alone", { board: board("a"), stored: sub("a"), sub: sub("b", { age: 1, origin: "unnamed" }) }, ["ignore"]],
  ["leaves another deployment's alone while the stored one pays", { board: board("a"), stored: sub("a"), sub: sub("b", { age: 1, origin: "other" }) }, ["ignore"]],
  ["leaves another deployment's alone when nothing pays", { board: board("a"), stored: sub("a", { status: "canceled" }), sub: sub("b", { age: 1, origin: "other" }) }, ["ignore"]],

  // Closed for good: what was decided stays, whatever happened to the stored one since.
  ["never adopts a duplicate, even once the stored one stopped paying", { board: board("a"), stored: sub("a", { status: "canceled" }), sub: sub("b", { age: 1 }), closure: closed("duplicate", 1) }, ["duplicate b"]],
  ["never adopts a superseded one that recovers", { board: board("b"), stored: sub("b", { age: 1, status: "canceled" }), sub: sub("a", { age: 2 }), closure: closed("superseded", 1) }, ["superseded a"]],
  ["refunds a later payment on a duplicate", { board: board("a"), stored: sub("a"), sub: sub("b", { age: 1, status: "canceled" }), closure: closed("duplicate", 1), invoice: paid("in_late", 0) }, ["duplicate b"]],
  ["leaves a closed duplicate be when nothing new was paid", { board: board("a"), stored: sub("a"), sub: sub("b", { age: 1, status: "canceled" }), closure: closed("duplicate", 1) }, ["ignore"]],
  ["… or the invoice was $0", { board: board("a"), stored: sub("a"), sub: sub("b", { age: 1, status: "canceled" }), closure: closed("duplicate", 1), invoice: paid("in_0", 0, 0) }, ["ignore"]],
  ["raises an alert, never a refund, for a payment on a superseded one", { board: board("b"), stored: sub("b", { age: 1 }), sub: sub("a", { age: 2, status: "canceled" }), closure: closed("superseded", 1), invoice: paid("in_late", 0) }, ["alert paid_after_supersede in_late"]],
  ["… in the same second too", { board: board("b"), stored: sub("b", { age: 1 }), sub: sub("a", { age: 2, status: "canceled" }), closure: closed("superseded", 1), invoice: paid("in_late", 1) }, ["alert paid_after_supersede in_late"]],
  ["… also when Stripe stamps it a little before the decision (clocks, or paid while it was being decided)", { board: board("b"), stored: sub("b", { age: 1 }), sub: sub("a", { age: 2, status: "canceled" }), closure: closed("superseded", 1), invoice: paid("in_skew", 1 + 0.5 / 24) }, ["alert paid_after_supersede in_skew"]],
  ["… and alerts, besides stopping it, when it's live", { board: board("b"), stored: sub("b", { age: 1 }), sub: sub("a", { age: 2 }), closure: closed("superseded", 1), invoice: paid("in_skew", 1 + 0.5 / 24) }, ["alert paid_after_supersede in_skew", "superseded a"]],
  ["… but not from over an hour before: that's its history", { board: board("b"), stored: sub("b", { age: 1 }), sub: sub("a", { age: 2, status: "canceled" }), closure: closed("superseded", 1), invoice: paid("in_old", 1 + 2 / 24) }, ["ignore"]],
  ["… nor from days before", { board: board("b"), stored: sub("b", { age: 1 }), sub: sub("a", { age: 2, status: "canceled" }), closure: closed("superseded", 1), invoice: paid("in_old", 2) }, ["ignore"]],
  ["… and still stops it if it's live", { board: board("b"), stored: sub("b", { age: 1 }), sub: sub("a", { age: 2 }), closure: closed("superseded", 1), invoice: paid("in_late", 0) }, ["alert paid_after_supersede in_late", "superseded a"]],

  // Two checkouts at once, the newer stored first: the older one is the board's, whichever event came first.
  ["makes an older one of ours the board's, and the newer stored one the duplicate", { board: board("b"), stored: sub("b", { age: 1 }), sub: sub("a", { age: 2 }) }, ["duplicate b", "store a active"]],
  ["… a trialing one too", { board: board("b"), stored: sub("b", { age: 1 }), sub: sub("a", { age: 2, status: "trialing" }) }, ["duplicate b", "store a trialing"]],
  ["asks a person when they're further apart than overlapping checkouts can be", { board: board("b"), stored: sub("b", { age: 1 }), sub: sub("a", { age: 2.1 }) }, ["alert two_paying a b"]],
  ["asks a person when the stored one was made by hand", { board: board("b"), stored: sub("b", { age: 1, origin: "unnamed" }), sub: sub("a", { age: 2 }) }, ["alert two_paying a b"]],
  ["never lets a past-due older one take over", { board: board("b"), stored: sub("b", { age: 1 }), sub: sub("a", { age: 2, status: "past_due" }) }, ["ignore"]],
  ["… nor an unpaid one", { board: board("b"), stored: sub("b", { age: 1 }), sub: sub("a", { age: 2, status: "unpaid" }) }, ["ignore"]],
  ["cancels an older incomplete one without a refund, so it can't take over later", { board: board("b"), stored: sub("b", { age: 1 }), sub: sub("a", { age: 2, status: "incomplete" }) }, ["superseded a"]],
  ["leaves an older hand-made incomplete one alone", { board: board("b"), stored: sub("b", { age: 1 }), sub: sub("a", { age: 2, status: "incomplete", origin: "unnamed" }) }, ["ignore"]],

  // Superseded: a newcomer takes over from a stored one that stopped paying.
  ["closes a stored one past its grace when a paying one takes over", { board: board("a", at(-14)), stored: sub("a", { status: "past_due" }), sub: sub("b", { age: 1 }) }, ["superseded a", "store b active"]],
  ["… an unpaid one", { board: board("a"), stored: sub("a", { status: "unpaid" }), sub: sub("b", { age: 1 }) }, ["superseded a", "store b active"]],
  ["… a paused one", { board: board("a"), stored: sub("a", { status: "paused" }), sub: sub("b", { age: 1 }) }, ["superseded a", "store b active"]],
  ["remembers that one that has ended was the board's", { board: board("a"), stored: sub("a", { status: "canceled" }), sub: sub("b", { age: 1 }) }, ["superseded a (ended)", "store b active"]],
  ["… also when an older one takes over, so its history is never refunded as a duplicate's", { board: board("b"), stored: sub("b", { age: 100, status: "canceled" }), sub: sub("a", { age: 400 }) }, ["superseded b (ended)", "store a active"]],
  ["… and its late events change nothing", { board: board("a"), stored: sub("a", { age: 400 }), sub: sub("b", { age: 100, status: "canceled" }), closure: closed("superseded", 1) }, ["ignore"]],
  ["takes over from a hand-made one without closing it", { board: board("a"), stored: sub("a", { status: "unpaid", origin: "unnamed" }), sub: sub("b", { age: 1 }) }, ["store b active"]],
  ["takes over from one Stripe no longer has", { board: board("a"), stored: gone("a"), sub: sub("b", { age: 1, status: "incomplete" }) }, ["store b incomplete"]],
  ["lets a newcomer that doesn't pay yet replace one that has ended", { board: board("a"), stored: sub("a", { status: "canceled" }), sub: sub("b", { age: 1, status: "incomplete" }) }, ["superseded a (ended)", "store b incomplete"]],
  ["doesn't let one that doesn't pay replace a live one", { board: board("a"), stored: sub("a", { status: "unpaid" }), sub: sub("b", { age: 1, status: "incomplete" }) }, ["ignore"]],
  ["… nor a past-due one", { board: board("a"), stored: sub("a", { status: "unpaid" }), sub: sub("b", { age: 1, status: "past_due" }) }, ["ignore"]],
  ["ignores an older one that has ended, when the stored one has too", { board: board("b"), stored: sub("b", { age: 1, status: "canceled" }), sub: sub("a", { age: 2, status: "canceled" }) }, ["ignore"]],

  // Deleted boards: ours are cancelled, payments after the delete raise an alert, nothing is refunded.
  ["cancels a live one of ours whose board was deleted", { board: deleted(1), sub: sub("a") }, ["cancel a"]],
  ["does nothing more for a cancelled one", { board: deleted(1), sub: sub("a", { status: "canceled" }) }, ["ignore"]],
  ["raises an alert, never a refund, for a payment after the delete", { board: deleted(1), sub: sub("a", { status: "canceled" }), invoice: paid("in_x", 0) }, ["alert paid_after_delete in_x"]],
  ["… in the same second too", { board: deleted(1), sub: sub("a", { status: "canceled" }), invoice: paid("in_x", 1) }, ["alert paid_after_delete in_x"]],
  ["… first, before cancelling", { board: deleted(1), sub: sub("b", { age: 0 }), invoice: paid("in_b", 0) }, ["alert paid_after_delete in_b", "cancel b"]],
  ["… on one that was closed as a duplicate too", { board: deleted(1), sub: sub("b", { status: "canceled" }), closure: closed("duplicate", 2), invoice: paid("in_b", 0) }, ["alert paid_after_delete in_b"]],
  ["raises no alert for a payment from before the delete", { board: deleted(1), sub: sub("a", { status: "canceled" }), invoice: paid("in_x", 2) }, ["ignore"]],
  ["raises no alert for a $0 invoice", { board: deleted(1), sub: sub("a", { status: "canceled" }), invoice: paid("in_x", 0, 0) }, ["ignore"]],
  ["raises an alert for a hand-made one, without cancelling it", { board: deleted(1), sub: sub("a", { origin: "unnamed" }), invoice: paid("in_x", 0) }, ["alert paid_after_delete in_x"]],
  ["leaves another deployment's alone", { board: deleted(1), sub: sub("a", { origin: "other" }), invoice: paid("in_x", 0) }, ["ignore"]],
];

describe("decide", () => {
  it.each(cases)("%s", (_, input, expected) => {
    expect(run(input)).toEqual(expected);
  });

  it("refunds a duplicate's payments only from its own creation on", () => {
    const b = sub("b", { age: 1 });
    expect(decide({ now, board: board("a"), stored: sub("a"), sub: b })).toEqual([{ do: "close", sub: "b", kind: "duplicate", since: new Date(b.created), settled: false }]);
  });

  it("stores everything Settings shows, and keeps the past-due stamp of the stored subscription", () => {
    const [e] = decide({ now, board: board("a", at(-3)), sub: sub("a", { status: "past_due", price: "founding_yearly", cancelAtPeriodEnd: true }) });
    expect(e).toEqual({
      do: "store",
      state: {
        stripeSubscriptionId: "a",
        stripeCustomerId: "cus_1",
        status: "past_due",
        price: "founding_yearly",
        currentPeriodEnd: at(10),
        cancelAtPeriodEnd: true,
        pastDueSince: at(-3),
      },
    });
    // A newcomer that's past due starts its grace now; one that recovers drops the stamp.
    expect(decide({ now, board: board(null), sub: sub("b", { status: "past_due" }) })[0]).toMatchObject({ state: { pastDueSince: now } });
    expect(decide({ now, board: board("a", at(-3)), sub: sub("a") })[0]).toMatchObject({ state: { pastDueSince: null } });
  });

  it("counts whole seconds, as Stripe does, when comparing a payment with a moment", () => {
    const at = new Date("2026-11-26T12:00:00.900Z");
    expect(paidSince(new Date("2026-11-26T12:00:00Z"), at)).toBe(true);
    expect(paidSince(new Date("2026-11-26T11:59:59Z"), at)).toBe(false);
  });
});
