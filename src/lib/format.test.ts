import { describe, expect, it } from "vitest";
import { longDate, relative, shortDate, target } from "./format";

describe("format", () => {
  it("formats dates in English, independent of the server locale", () => {
    expect(shortDate("2026-11-04")).toBe("4 Nov");
    expect(shortDate("2026-11-04", true)).toBe("4 Nov 2026");
    expect(longDate("2026-09-23")).toBe("23 September 2026");
  });

  it("says how long ago, like the prototype", () => {
    const today = "2026-11-14";
    expect(relative("2026-11-14", today)).toBe("today");
    expect(relative("2026-11-13", today)).toBe("yesterday");
    expect(relative("2026-11-10", today)).toBe("4 days ago");
    expect(relative("2026-11-05", today)).toBe("1 week ago");
    expect(relative("2026-10-28", today)).toBe("2 weeks ago");
    expect(relative("2026-09-14", today)).toBe("2 months ago");
  });

  it("reads loose targets", () => {
    expect(target("month", "2026-11")).toEqual({ short: "Nov", mid: "Nov 2026", long: "November 2026" });
    expect(target("quarter", "2027-Q1")).toEqual({ short: "Q1", mid: "Q1 2027", long: "Q1 2027" });
    expect(target("soon", null)).toEqual({ short: "Soon", mid: "Soon", long: "Soon" });
    expect(target("none", null)).toBeNull();
    expect(target("month", "garbage")).toBeNull();
  });
});
