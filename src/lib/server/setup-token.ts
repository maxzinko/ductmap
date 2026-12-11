import "server-only";
import { timingSafeEqual } from "node:crypto";
import { instanceRow } from "./instance";
import { sha256 } from "./secrets";
import { normalizeToken } from "../setup-token-format";

export { newToken, normalizeToken, setupBanner } from "../setup-token-format";

/**
 * The one-time setup token. A fresh self-hosted instance is open to whoever reaches it first, so the wizard asks
 * for a token that only someone with access to the server log can read. A new token is printed on every start
 * until setup is done (src/instrumentation.ts); only its hash is stored.
 */

export const SETUP_COOKIE = "ductmap_setup";

export async function tokenMatches(input: string | undefined | null): Promise<boolean> {
  if (!input) return false;
  const row = await instanceRow();
  if (!row.setupTokenHash || row.setupCompletedAt) return false;
  const a = Buffer.from(sha256(normalizeToken(input)));
  const b = Buffer.from(row.setupTokenHash);
  return a.length === b.length && timingSafeEqual(a, b);
}
