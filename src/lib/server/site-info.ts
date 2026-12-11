import "server-only";
import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { Agent, fetch as undiciFetch } from "undici";
import { mode } from "./instance";
import { MAX_UPLOAD, saveImage } from "./uploads";

/**
 * "Fill in from my website" on the product step: reads the site's name, description, theme colour and icon.
 * Fetches at most 1 MB of HTML and one icon, with a timeout. In the cloud it refuses private addresses, so it
 * can't be pointed at internal services; a self-hosted owner may well want an intranet site, so it's allowed there.
 */

export type SiteInfo = { url: string; name: string | null; tagline: string | null; color: string | null; logoUrl: string | null };

const TIMEOUT = 6000;

/** Addresses a lookup must never reach in the cloud: private, loopback, link-local, metadata, mapped and reserved. */
const BLOCKED = (() => {
  const list = new BlockList();
  for (const [net, bits] of [
    ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
    ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 4], ["240.0.0.0", 4],
  ] as const) list.addSubnet(net, bits, "ipv4");
  for (const [net, bits] of [
    ["::", 128], ["::1", 128], ["64:ff9b::", 96], ["2002::", 16], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8],
  ] as const) list.addSubnet(net, bits, "ipv6");
  return list;
})();

/** True for anything that isn't a plain public address, including things that aren't addresses at all. */
export function isPrivate(ip: string): boolean {
  const bare = ip.replace(/^\[|\]$/g, "");
  const kind = isIP(bare);
  if (!kind) return true;
  if (kind === 4) return BLOCKED.check(bare, "ipv4");
  // An IPv4-mapped IPv6 address (::ffff:a.b.c.d, written either way) is judged by the IPv4 address inside.
  // (A ::ffff:0:0/96 rule can't be used: BlockList matches every IPv4 address against it too.)
  const normal = new URL(`http://[${bare}]/`).hostname.slice(1, -1);
  const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(normal);
  if (mapped) {
    const n = (parseInt(mapped[1], 16) << 16) | parseInt(mapped[2], 16);
    return BLOCKED.check([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join("."), "ipv4");
  }
  return BLOCKED.check(bare, "ipv6");
}

async function guard(url: URL) {
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("Use an http or https address.");
  if (mode() !== "cloud") return;
  // URL keeps IPv6 literals in brackets ("[::1]"), and connecting to a literal skips the agent's lookup: check here.
  const literal = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(literal) && isPrivate(literal)) throw new Error("That address is on a private network.");
}

/**
 * Cloud only: an HTTP client that checks the address it actually connects to. Checking a name and then letting
 * fetch look it up again would let a name that answers differently the second time (DNS rebinding) reach an
 * internal service; checking inside the connection's own lookup closes that gap, redirects included.
 */
let guarded: Agent | null = null;
function guardedAgent() {
  guarded ??= new Agent({
    connect: {
      lookup(hostname, options, callback) {
        // Node asks for every address (`all`) when it races IPv4 and IPv6; answer in the shape it asked for.
        lookup(hostname, { family: options.family, all: true })
          .then((found) => {
            const ok = found.filter((a) => !isPrivate(a.address));
            if (!ok.length) return callback(new Error("That address is on a private network."), "", 0);
            if (options.all) (callback as unknown as (e: null, a: typeof ok) => void)(null, ok);
            else callback(null, ok[0].address, ok[0].family);
          })
          .catch((error: Error) => callback(error, "", 0));
      },
    },
  });
  return guarded;
}

async function get(url: URL, accept: string, limit: number): Promise<{ url: URL; type: string; bytes: Uint8Array }> {
  let current = url;
  for (let hop = 0; hop < 4; hop++) {
    await guard(current);
    const res = await undiciFetch(current, {
      dispatcher: mode() === "cloud" ? guardedAgent() : undefined,
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT),
      headers: { accept, "user-agent": "Ductmap (site preview)" },
    }).catch((error: Error & { cause?: Error }) => {
      // fetch wraps connection errors; surface the guard's own reason.
      throw error.cause?.message.includes("private network") ? error.cause : error;
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      current = new URL(res.headers.get("location")!, current);
      continue;
    }
    if (!res.ok || !res.body) throw new Error(`The site answered ${res.status}.`);
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (size < limit) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.byteLength;
    }
    await reader.cancel().catch(() => {});
    const bytes = new Uint8Array(size);
    let at = 0;
    for (const c of chunks) {
      bytes.set(c, at);
      at += c.byteLength;
    }
    return { url: current, type: res.headers.get("content-type") ?? "", bytes: bytes.subarray(0, Math.min(size, limit)) };
  }
  throw new Error("Too many redirects.");
}

const decode = (s: string) =>
  s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/\s+/g, " ")
    .trim();

function attrs(tag: string) {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([a-zA-Z:-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g)) out[m[1].toLowerCase()] = m[3] ?? m[4] ?? m[5] ?? "";
  return out;
}

/** Pulls name, description, colour and icon candidates out of a page's <head>. Exported for tests. */
export function parseHead(html: string) {
  const head = html.slice(0, html.search(/<\/head>/i) >>> 0 || html.length);
  const metas = [...head.matchAll(/<meta\b[^>]*>/gi)].map((m) => attrs(m[0]));
  const meta = (key: string) => metas.find((m) => (m.property ?? m.name)?.toLowerCase() === key)?.content;
  const links = [...head.matchAll(/<link\b[^>]*>/gi)].map((m) => attrs(m[0]));
  const icons = links
    .filter((l) => /(^|\s)(apple-touch-icon|icon)(\s|$)/i.test(l.rel ?? ""))
    .map((l) => ({ href: l.href, size: Number((l.sizes ?? "").split("x")[0]) || (/apple-touch/i.test(l.rel) ? 180 : 32) }))
    .filter((l) => l.href)
    .sort((a, b) => b.size - a.size);
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1];
  const name = meta("og:site_name") ?? meta("application-name") ?? (title ? title.split(/\s+[|·–—-]\s+/)[0] : undefined);
  const color = meta("theme-color");
  return {
    name: name ? decode(name) : null,
    tagline: (() => {
      const d = meta("description") ?? meta("og:description");
      return d ? decode(d) : null;
    })(),
    color: color && /^#[0-9a-f]{6}$/i.test(color.trim()) ? color.trim().toLowerCase() : null,
    icons: icons.map((i) => i.href),
  };
}

export async function siteInfo(input: string): Promise<SiteInfo> {
  const url = new URL(/^https?:\/\//i.test(input.trim()) ? input.trim() : `https://${input.trim()}`);
  const page = await get(url, "text/html", 1024 * 1024);
  const parsed = parseHead(new TextDecoder().decode(page.bytes));
  let logoUrl: string | null = null;
  for (const href of [...parsed.icons, "/favicon.ico"].slice(0, 3)) {
    try {
      const icon = await get(new URL(href, page.url), "image/*", MAX_UPLOAD);
      logoUrl = await saveImage(icon.bytes);
      break;
    } catch {
      // try the next candidate
    }
  }
  return { url: page.url.toString(), name: parsed.name, tagline: parsed.tagline, color: parsed.color, logoUrl };
}
