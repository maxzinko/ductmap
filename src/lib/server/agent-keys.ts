import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * API keys for AI agents (Settings → AI agents, src/lib/server/agents.ts): the format, hashing and scopes. No
 * database here, so it's tested on its own.
 *
 * A key is `dm_live_` and 48 hex characters (24 random bytes). Its first 8 hex characters with the `dm_live_` in
 * front are its prefix: stored as is (unique), shown in Settings, used to find the row. The whole key is only ever
 * stored as its SHA-256. A fast hash is right here: the key is random and long, so there is nothing to guess.
 */

export const KEY_START = "dm_live_";
const SECRET_HEX = 48;
const PREFIX_HEX = 8;
const KEY_PATTERN = new RegExp(`^${KEY_START}[0-9a-f]{${SECRET_HEX}}$`);

export type KeyScope = "read" | "write";

export const hashKey = (key: string) => createHash("sha256").update(key, "utf8").digest("hex");

/** A new key: the secret (shown once), its prefix and its hash (stored). */
export function generateKey(): { key: string; prefix: string; hash: string } {
  const key = `${KEY_START}${randomBytes(SECRET_HEX / 2).toString("hex")}`;
  return { key, prefix: key.slice(0, KEY_START.length + PREFIX_HEX), hash: hashKey(key) };
}

/** The prefix of a well-formed key, or null for anything that isn't one (so it's never looked up). */
export function prefixOf(key: string): string | null {
  return KEY_PATTERN.test(key) ? key.slice(0, KEY_START.length + PREFIX_HEX) : null;
}

/** The token from an `Authorization: Bearer <token>` header, or null. */
export function bearerToken(header: string | null | undefined): string | null {
  const m = /^Bearer[ \t]+(\S+)[ \t]*$/i.exec(header ?? "");
  return m ? m[1] : null;
}

/** Compares two SHA-256 hex digests in constant time. Anything that isn't one never matches. */
export function sameHash(a: string, b: string): boolean {
  if (!/^[0-9a-f]{64}$/.test(a) || !/^[0-9a-f]{64}$/.test(b)) return false;
  return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}

/** Whether a key with `scope` may do something that needs `need`. Read and write keys read; only write keys write. */
export const allows = (scope: KeyScope, need: KeyScope) => scope === "write" || need === "read";

export const SCOPE_LABEL: Record<KeyScope, string> = { read: "Read only", write: "Read and write" };
