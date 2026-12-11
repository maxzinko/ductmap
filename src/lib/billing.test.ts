import { describe, expect, it } from "vitest";
import { deferredUntil, effectivePlan, pastDueStamp, priceKey, readPriceKey, subscriptionPays, trialDaysLeft } from "./billing";

const now = new Date("2026-11-26T12:00:00Z");
const days = (n: number) => new Date(now.getTime() + n * 86_400_000);
const row = (over: Partial<{ comped: boolean; trialEndsAt: Date | null; status: string | null; pastDueSince: Date | null }> = {}) => ({
  comped: false,
  trialEndsAt: null,
  status: null,
  ...over,
});

describe("effectivePlan", () => {
  it("is always self when self-hosted", () => {
    expect(effectivePlan("self", row({ comped: true }), now)).toBe("self");
    expect(effectivePlan("self", null, now)).toBe("self");
  });

  it("is free for a cloud board with no billing row", () => {
    expect(effectivePlan("cloud", null, now)).toBe("free");
  });

  it("is paid during the trial and free once it ends", () => {
    expect(effectivePlan("cloud", row({ trialEndsAt: days(3) }), now)).toBe("paid");
    expect(effectivePlan("cloud", row({ trialEndsAt: days(-1) }), now)).toBe("free");
    expect(effectivePlan("cloud", row({ trialEndsAt: now }), now)).toBe("free");
  });

  it("is paid while the subscription is active, trialing or past due", () => {
    for (const status of ["active", "trialing", "past_due"]) expect(effectivePlan("cloud", row({ status }), now)).toBe("paid");
  });

  it("is free once the subscription is cancelled, unpaid or never finished", () => {
    for (const status of ["canceled", "unpaid", "incomplete", "incomplete_expired", "paused"]) {
      expect(effectivePlan("cloud", row({ status }), now)).toBe("free");
    }
  });

  it("keeps a subscription that ended during the trial on the trial", () => {
    expect(effectivePlan("cloud", row({ status: "canceled", trialEndsAt: days(2) }), now)).toBe("paid");
  });

  it("is paid when comped, whatever else", () => {
    expect(effectivePlan("cloud", row({ comped: true, status: "canceled", trialEndsAt: days(-30) }), now)).toBe("paid");
  });
});

describe("trialDaysLeft", () => {
  it("rounds up and stops at zero", () => {
    expect(trialDaysLeft(days(14), now)).toBe(14);
    expect(trialDaysLeft(new Date(now.getTime() + 3600_000), now)).toBe(1);
    expect(trialDaysLeft(days(-2), now)).toBe(0);
    expect(trialDaysLeft(null, now)).toBe(0);
  });
});

describe("price keys", () => {
  it("round-trip", () => {
    expect(priceKey("yearly", true)).toBe("founding_yearly");
    expect(priceKey("monthly", false)).toBe("paid_monthly");
    expect(readPriceKey("founding_monthly")).toEqual({ period: "monthly", founding: true });
    expect(readPriceKey("paid_yearly")).toEqual({ period: "yearly", founding: false });
    expect(readPriceKey("something_else")).toBeNull();
    expect(readPriceKey(null)).toBeNull();
  });
});

describe("past_due grace", () => {
  it("keeps Pro for 14 days from when the subscription first turned past due, then stops", () => {
    expect(subscriptionPays({ status: "past_due", pastDueSince: days(-13) }, now)).toBe(true);
    expect(subscriptionPays({ status: "past_due", pastDueSince: days(-15) }, now)).toBe(false);
    expect(effectivePlan("cloud", row({ status: "past_due", pastDueSince: days(-15) }), now)).toBe("free");
    expect(effectivePlan("cloud", row({ status: "past_due", pastDueSince: days(-1) }), now)).toBe("paid");
  });

  it("gives a past-due subscription without a stamp its full grace, and never caps an active one", () => {
    expect(subscriptionPays({ status: "past_due", pastDueSince: null }, now)).toBe(true);
    expect(subscriptionPays({ status: "active", pastDueSince: days(-30) }, now)).toBe(true);
  });

  it("stamps the first time a subscription turns past due, keeps the stamp, and clears it on recovery", () => {
    expect(pastDueStamp("past_due", null, now)).toEqual(now);
    expect(pastDueStamp("past_due", days(-3), now)).toEqual(days(-3));
    expect(pastDueStamp("active", days(-3), now)).toBeNull();
  });
});

describe("deferredUntil", () => {
  it("defers the first payment to the trial's end only when that's more than two days away", () => {
    expect(deferredUntil(days(5), now)).toEqual(days(5));
    expect(deferredUntil(days(2), now)).toBeNull();
    expect(deferredUntil(null, now)).toBeNull();
  });
});

