import { describe, expect, it } from "vitest";
import { decrypt, encrypt } from "./secrets";

describe("secrets", () => {
  it("round-trips with the same auth secret", () => {
    const sealed = encrypt("re_123", "one");
    expect(sealed.startsWith("v1.")).toBe(true);
    expect(sealed).not.toContain("re_123");
    expect(decrypt(sealed, "one")).toBe("re_123");
  });
  it("returns null with another secret or a plain value", () => {
    expect(decrypt(encrypt("x", "one"), "two")).toBeNull();
    expect(decrypt("plain", "one")).toBeNull();
  });
  it("refuses a truncated auth tag", () => {
    const [v, iv, tag, data] = encrypt("re_123", "one").split(".");
    const full = Buffer.from(tag, "base64url");
    expect(full).toHaveLength(16);
    for (const n of [4, 8, 12, 15]) {
      expect(decrypt([v, iv, full.subarray(0, n).toString("base64url"), data].join("."), "one")).toBeNull();
    }
  });
  it("keeps each purpose's values to its own key", () => {
    const undo = encrypt("x", "one", "undo");
    expect(decrypt(undo, "one", "undo")).toBe("x");
    expect(decrypt(undo, "one")).toBeNull();
    expect(decrypt(encrypt("x", "one"), "one", "undo")).toBeNull();
  });
});
