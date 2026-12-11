import { describe, expect, it } from "vitest";
import { LIMITS } from "./limits";
import { allow, clientIp, hit, recent } from "./rate-limit";

describe("hit", () => {
  it("allows max hits per window, then refuses until they age out", () => {
    const t = 1_000_000;
    for (let i = 0; i < 3; i++) expect(hit("k", 3, 1000, t + i)).toBe(true);
    expect(hit("k", 3, 1000, t + 10)).toBe(false);
    expect(hit("k", 3, 1000, t + 1001)).toBe(true);
  });
});

describe("recent", () => {
  it("counts the hits in the window without adding one", () => {
    const t = 2_000_000;
    hit("r", 10, 1000, t);
    hit("r", 10, 1000, t + 500);
    expect(recent("r", 1000, t + 600)).toBe(2);
    expect(recent("r", 1000, t + 600)).toBe(2);
    expect(recent("r", 1000, t + 1200)).toBe(1);
    expect(recent("nobody", 1000, t)).toBe(0);
  });
});

describe("clientIp", () => {
  it("takes the address the nearest proxy appended, not the client's own claim", () => {
    expect(clientIp(new Headers({ "x-forwarded-for": "6.6.6.6, 203.0.113.9" }))).toBe("203.0.113.9");
    expect(clientIp(new Headers())).toBe("unknown");
  });
});

describe("allow", () => {
  it("is hit with a window from limits.ts", () => {
    const t = 3_000_000;
    const w = LIMITS.reportsPerIp;
    for (let i = 0; i < w.max; i++) expect(allow("report-test", w, t + i)).toBe(true);
    expect(allow("report-test", w, t + w.max)).toBe(false);
    expect(allow("report-test", w, t + w.windowMs + w.max)).toBe(true);
  });
});

describe("LIMITS", () => {
  it("keeps every in-memory window to an hour or less, as the privacy policy says", () => {
    for (const [name, v] of Object.entries(LIMITS)) {
      if (typeof v === "number") expect(v, name).toBeGreaterThan(0);
      else {
        expect(v.max, name).toBeGreaterThan(0);
        expect(v.windowMs, name).toBeLessThanOrEqual(3600_000);
      }
    }
  });
});
