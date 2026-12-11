import "server-only";
import { randomBytes } from "node:crypto";
import { decrypt, encrypt } from "./secrets";

/**
 * Undo for a change whose "before" the browser can't be trusted to hand back (a cancelled invite's token hash, a
 * removed teammate). The action seals what Undo needs, for this board and a few minutes; the Undo action opens it.
 * Sealed with AES-GCM under a key of its own derived from the instance's auth secret, so the browser can neither
 * read nor change it, a token from one board does nothing on another, and nothing else sealed with the auth secret
 * opens as one. Each token has a random `nonce`, so the caller can make it work once (see settings/actions.ts).
 */

const TTL_MS = 15 * 60_000;
const PURPOSE = "undo";

type Envelope<T> = { k: string; b: string; exp: number; n: string; d: T };

export function sealUndo<T>(kind: string, boardId: string, data: T, secret: string, now = Date.now()): string {
  const env: Envelope<T> = { k: kind, b: boardId, exp: now + TTL_MS, n: randomBytes(16).toString("base64url"), d: data };
  return encrypt(JSON.stringify(env), secret, PURPOSE);
}

/**
 * What `sealUndo` sealed and the token's nonce, or null: tampered with, sealed for another kind or board, or older
 * than 15 minutes.
 */
export function openUndo<T>(token: unknown, kind: string, boardId: string, secret: string, now = Date.now()): { data: T; nonce: string } | null {
  if (typeof token !== "string" || token.length > 4000) return null;
  const plain = decrypt(token, secret, PURPOSE);
  if (!plain) return null;
  try {
    const env = JSON.parse(plain) as Envelope<T>;
    if (env.k !== kind || env.b !== boardId || !(env.exp > now) || typeof env.n !== "string") return null;
    return { data: env.d, nonce: env.n };
  } catch {
    return null;
  }
}
