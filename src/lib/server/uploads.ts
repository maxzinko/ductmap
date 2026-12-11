import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

/**
 * Uploaded files (board logos and post art). Two places they can live, behind the same two functions:
 * - Self-hosted: a folder (a Docker volume in compose.yaml).
 * - Cloud: a private Vercel Blob store, used when BLOB_READ_WRITE_TOKEN is set (the Blob integration sets it).
 * Either way they're served from /uploads/<name> by this app, so stored URLs don't depend on where the bytes are,
 * and SVGs always get the locked-down headers in app/uploads/[name].
 */

// Runtime data, not source: tell the bundler not to trace the whole project from this path.
export const uploadsDir = () => resolve(/* turbopackIgnore: true */ process.env.UPLOADS_DIR ?? "./uploads");

export const MAX_UPLOAD = 1024 * 1024;

const TYPES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/svg+xml": "svg",
  "image/x-icon": "ico",
  "image/vnd.microsoft.icon": "ico",
};
const MIME = Object.fromEntries(Object.entries(TYPES).map(([m, e]) => [e, m]));

/** Sniffs the real type from the first bytes, so a renamed file can't pass as an image. */
export function sniff(bytes: Uint8Array): string | null {
  const b = bytes;
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return "image/gif";
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45) return "image/webp";
  if (b[0] === 0x00 && b[1] === 0x00 && b[2] === 0x01 && b[3] === 0x00) return "image/x-icon";
  const head = new TextDecoder().decode(b.slice(0, 512)).trimStart().toLowerCase();
  if (head.startsWith("<svg") || (head.startsWith("<?xml") && head.includes("<svg"))) return "image/svg+xml";
  return null;
}

/** Saves an image and returns the path it's served from, e.g. "/uploads/3f2a….png". */
export async function saveImage(bytes: Uint8Array): Promise<string> {
  if (bytes.byteLength > MAX_UPLOAD) throw new Error("That image is over 1 MB.");
  const type = sniff(bytes);
  if (!type) throw new Error("That isn’t a PNG, JPG, WebP, GIF, ICO or SVG image.");
  const name = `${randomUUID()}.${TYPES[type]}`;
  if (blobConnected()) {
    const { put } = await import("@vercel/blob");
    await put(`uploads/${name}`, Buffer.from(bytes), { access: "private", contentType: type, addRandomSuffix: false });
  } else {
    await mkdir(uploadsDir(), { recursive: true });
    await writeFile(join(uploadsDir(), name), bytes);
  }
  return `/uploads/${name}`;
}

/** Reads an upload by its file name. Names are ours (uuid.ext), so anything else is refused. */
export async function readUpload(name: string): Promise<{ bytes: Buffer; type: string } | null> {
  const m = /^[0-9a-f-]{36}\.(png|jpg|webp|gif|svg|ico)$/.exec(name);
  if (!m) return null;
  try {
    if (blobConnected()) {
      const { get } = await import("@vercel/blob");
      const found = await get(`uploads/${name}`, { access: "private" });
      if (!found || found.statusCode !== 200) return null;
      return { bytes: Buffer.from(await new Response(found.stream).arrayBuffer()), type: MIME[m[1]] };
    }
    return { bytes: await readFile(join(uploadsDir(), name)), type: MIME[m[1]] };
  } catch (error) {
    // A missing file is a 404; anything else (a Blob outage, a bad token) should show up in the log.
    if ((error as NodeJS.ErrnoException)?.code !== "ENOENT") console.error(`[ductmap] Couldn't read upload ${name}:`, error);
    return null;
  }
}

/**
 * Where uploads go: the Blob store when one is connected, else the folder. On Vercel only production uses it, so a
 * preview deploy can't write into the production store (the integration shares its token with every environment).
 */
export const blobConnected = () =>
  !!process.env.BLOB_READ_WRITE_TOKEN && (!process.env.VERCEL_ENV || process.env.VERCEL_ENV === "production");
