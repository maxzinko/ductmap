import { describe, expect, it } from "vitest";
import { digestWeek, pick, rankOf, wantsChangelog, wantsUpdates, type Candidate, type Sub } from "./notify";

const at = (d: string) => new Date(`${d}T10:00:00Z`);
const person = (id: string, over: Partial<Candidate> = {}): Candidate => ({
  visitorId: id,
  email: `${id}@example.com`,
  name: id,
  verified: true,
  sub: null,
  reason: "voted",
  at: at("2026-09-01"),
  ...over,
});
const sub = (s: Partial<NonNullable<Sub>>): Sub => ({ updates: true, changelog: "never", unsubscribedAt: null, ...s });

describe("who wants what", () => {
  it("gets updates without a subscription row, or with updates on and no unsubscribe", () => {
    expect(wantsUpdates(null)).toBe(true);
    expect(wantsUpdates(sub({}))).toBe(true);
    expect(wantsUpdates(sub({ updates: false }))).toBe(false);
    expect(wantsUpdates(sub({ unsubscribedAt: new Date() }))).toBe(false);
  });

  it("gets the changelog only when subscribed to that mode", () => {
    expect(wantsChangelog(null, "every")).toBe(false);
    expect(wantsChangelog(sub({ changelog: "every" }), "every")).toBe(true);
    expect(wantsChangelog(sub({ changelog: "weekly" }), "every")).toBe(false);
    expect(wantsChangelog(sub({ changelog: "weekly" }), "weekly")).toBe(true);
    expect(wantsChangelog(sub({ changelog: "every", unsubscribedAt: new Date() }), "every")).toBe(false);
  });
});

describe("pick", () => {
  it("emails each person once, however many ways they're connected", () => {
    const got = pick([person("a"), person("a", { at: at("2026-08-01") }), person("b")], wantsUpdates);
    expect(got.map((c) => c.visitorId)).toEqual(["a", "b"]);
    expect(got[0].at).toEqual(at("2026-08-01")); // the earliest connection
  });

  it("prefers being the author over a vote", () => {
    const got = pick([person("a", { at: at("2026-01-01") }), person("a", { reason: "posted", at: at("2026-05-01") })], wantsUpdates);
    expect(got).toHaveLength(1);
    expect(got[0].reason).toBe("posted");
  });

  it("drops unconfirmed visitors, unsubscribed ones and people who already heard", () => {
    const got = pick(
      [person("a", { verified: false }), person("b", { sub: sub({ unsubscribedAt: new Date() }) }), person("c", { sub: sub({ updates: false }) }), person("d"), person("e")],
      wantsUpdates,
      new Set(["e"]),
    );
    expect(got.map((c) => c.visitorId)).toEqual(["d"]);
  });

  it("never sends two emails to one address", () => {
    const got = pick([person("a", { email: "Same@Example.com" }), person("b", { email: "same@example.com " })], wantsUpdates);
    expect(got).toHaveLength(1);
  });
});

describe("rankOf", () => {
  it("orders people by when they first asked, and counts each once", () => {
    const { rank, of } = rankOf([
      person("late", { at: at("2026-10-01") }),
      person("early", { at: at("2026-02-01") }),
      person("late", { at: at("2026-03-01") }),
      person("ghost", { verified: false, at: at("2026-01-01") }),
    ]);
    expect(of).toBe(2);
    expect(rank.get("early")).toBe(1);
    expect(rank.get("late")).toBe(2);
    expect(rank.has("ghost")).toBe(false);
  });
});

describe("digestWeek", () => {
  it("isn't due before Monday 09:00", () => {
    expect(digestWeek(new Date(2026, 10, 16, 8, 59))).toBeNull(); // Monday 16 Nov, 08:59
  });

  it("covers the week before, from Monday 09:00 on", () => {
    const w = digestWeek(new Date(2026, 10, 16, 9, 0))!;
    expect(w.key).toBe("2026-11-16");
    expect(w.from).toEqual(new Date(2026, 10, 9));
    expect(w.until).toEqual(new Date(2026, 10, 16));
  });

  it("stays on the same week until the next Monday", () => {
    expect(digestWeek(new Date(2026, 10, 22, 23, 0))!.key).toBe("2026-11-16"); // Sunday
    expect(digestWeek(new Date(2026, 10, 18, 12, 0))!.key).toBe("2026-11-16"); // Wednesday
    expect(digestWeek(new Date(2026, 10, 23, 8, 0))).toBeNull(); // next Monday, too early
  });
});
