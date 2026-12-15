import { describe, expect, it } from "vitest";
import { cap, localDay, longDate, nameProblem, publicName, relative, shortDate, target } from "./format";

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

  it("shows a visitor's name as first name and initial, never in full", () => {
    expect(publicName("Maksym Zinko")).toBe("Maksym Z.");
    expect(publicName("  maksym   van  zinko ")).toBe("Maksym Z.");
    expect(publicName("Maksym")).toBe("Maksym");
    expect(publicName("Ana (Bea)")).toBe("Ana B.");
    expect(publicName("Zoë Ångström")).toBe("Zoë Å.");
    expect(publicName("Zinko, Maksym")).toBe("Maksym Z.");
    expect(publicName("Maksym Zinko, PhD")).toBe("Maksym Z.");
    expect(publicName("John Smith, Jr.")).toBe("John S.");
    expect(publicName("Maksym\tZinko")).toBe("Maksym Z.");
    expect(publicName("Maksym\nZinko")).toBe("Maksym Z.");
    expect(publicName("\u200B")).toBeNull();
    expect(publicName("...")).toBeNull();
    expect(publicName("Abcdefghijklmnopqrstuvwxyz")).toBe("Abcdefghijklmnopqrstuvwx");
    expect(publicName("Zinko, Maksym, PhD")).toBe("Maksym Z.");
    expect(publicName("محمد\u200Cرضا")).toBe("محمد\u200Cرضا");
    expect(publicName("   ")).toBeNull();
    expect(publicName(null)).toBeNull();
  });

  it("turns down names that are links or addresses", () => {
    for (const bad of ["https://spam.example", "me@example.com", "evil.com", "www.x", "a<b", "Max\nZinko", "Max\u202EZinko", "w\u200Bww.evil", "\u200B", "...", "evil.\u200Ccom", "evil.\u200Ecom", "x1.com"]) expect(nameProblem(bad)).not.toBeNull();
    for (const ok of ["Maksym Zinko", "Maksym Z.", "Zoë O'Brien-Ångström", "J. R. R. Tolkien", "St. John", "محمد\u200Cرضا", "", "  "]) expect(nameProblem(ok)).toBeNull();
  });

  it("writes today in the runtime's time zone, and capitalizes a value", () => {
    expect(localDay(new Date(2026, 11, 14, 23, 59))).toBe("2026-12-14");
    expect(localDay(new Date(2026, 0, 5, 0, 1))).toBe("2026-01-05");
    expect(cap("today")).toBe("Today");
    expect(cap("")).toBe("");
  });
});
