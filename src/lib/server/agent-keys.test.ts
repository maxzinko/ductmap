import { describe, expect, it } from "vitest";
import { allows, bearerToken, generateKey, hashKey, KEY_START, prefixOf, sameHash } from "./agent-keys";

describe("agent API keys", () => {
  it("makes long random keys with a short visible prefix", () => {
    const a = generateKey();
    const b = generateKey();
    expect(a.key).toMatch(/^dm_live_[0-9a-f]{48}$/);
    expect(a.key).not.toBe(b.key);
    expect(a.prefix).toBe(a.key.slice(0, KEY_START.length + 8));
    expect(a.prefix).toMatch(/^dm_live_[0-9a-f]{8}$/);
  });

  it("stores only a hash that doesn't contain the key", () => {
    const { key, hash } = generateKey();
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(hashKey(key));
    expect(hash).not.toContain(key.slice(KEY_START.length));
    expect(hashKey(`${key}x`)).not.toBe(hash);
  });

  it("finds the prefix of well-formed keys only", () => {
    const { key, prefix } = generateKey();
    expect(prefixOf(key)).toBe(prefix);
    for (const bad of ["", "dm_live_", `${key}0`, key.slice(0, -1), key.toUpperCase(), `dm_test_${key.slice(8)}`, ` ${key}`, "dm_live_' or 1=1 --"]) {
      expect(prefixOf(bad)).toBeNull();
    }
  });

  it("reads the token from a Bearer header", () => {
    expect(bearerToken("Bearer abc")).toBe("abc");
    expect(bearerToken("bearer   abc ")).toBe("abc");
    expect(bearerToken("Basic abc")).toBeNull();
    expect(bearerToken("Bearer")).toBeNull();
    expect(bearerToken("Bearer a b")).toBeNull();
    expect(bearerToken(null)).toBeNull();
  });

  it("compares hashes exactly, and refuses anything that isn't a hash", () => {
    const { hash } = generateKey();
    expect(sameHash(hash, hash)).toBe(true);
    expect(sameHash(hash, generateKey().hash)).toBe(false);
    expect(sameHash(hash, hash.slice(0, 63))).toBe(false);
    expect(sameHash("", "")).toBe(false);
    expect(sameHash(hash.toUpperCase(), hash)).toBe(false);
  });

  it("lets read keys read and only write keys write", () => {
    expect(allows("read", "read")).toBe(true);
    expect(allows("read", "write")).toBe(false);
    expect(allows("write", "read")).toBe(true);
    expect(allows("write", "write")).toBe(true);
  });
});
