import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * Encrypts secrets kept in the database (SMTP password, OAuth client secrets, the Gemini key) with a key derived
 * from the instance's auth secret, so a database dump alone doesn't hand them out. Format: `v1.<iv>.<tag>.<data>`.
 *
 * `purpose` picks the key. Each use gets its own, so a value sealed for one (an Undo token) can't be opened as
 * another. The default, "secrets", is the key for the settings in the database.
 */
const key = (authSecret: string, purpose: string) => createHash("sha256").update(`ductmap:${purpose}:${authSecret}`).digest();

/** GCM's full 16-byte tag. Node accepts shorter tags, which are far easier to forge, so those are refused. */
const TAG_BYTES = 16;

export function encrypt(plain: string, authSecret: string, purpose = "secrets"): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(authSecret, purpose), iv, { authTagLength: TAG_BYTES });
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv, cipher.getAuthTag(), data].map((p) => (typeof p === "string" ? p : p.toString("base64url"))).join(".");
}

/** Returns null when the value can't be read (wrong secret or purpose, changed, or not encrypted by us). */
export function decrypt(sealed: string, authSecret: string, purpose = "secrets"): string | null {
  const [v, iv, tag, data, extra] = sealed.split(".");
  if (v !== "v1" || !iv || !tag || data === undefined || extra !== undefined) return null;
  try {
    const authTag = Buffer.from(tag, "base64url");
    if (authTag.length !== TAG_BYTES) return null;
    const decipher = createDecipheriv("aes-256-gcm", key(authSecret, purpose), Buffer.from(iv, "base64url"), { authTagLength: TAG_BYTES });
    decipher.setAuthTag(authTag);
    return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

export const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

/** A random secret, for AUTH_SECRET when the owner didn't set one. */
export const randomSecret = () => randomBytes(32).toString("base64url");
