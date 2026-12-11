import "server-only";
import type { Window } from "./limits";

/**
 * A small in-memory rate limiter for the visitor flows: a sliding window of hits per key. Per process, which is what
 * a self-hosted instance runs; the per-address limits in the database (visitors.ts) hold across processes, this one
 * adds a per-IP ceiling on top.
 */
const hits = new Map<string, number[]>();

/** Records a hit; false when the key already had `max` hits in the last `windowMs`. */
export function hit(key: string, max: number, windowMs: number, now = Date.now()): boolean {
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= max) {
    hits.set(key, recent);
    return false;
  }
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 10_000) for (const [k, v] of hits) if (!v.some((t) => now - t < windowMs)) hits.delete(k);
  return true;
}

/** `hit` with a window from limits.ts. */
export const allow = (key: string, w: Window, now = Date.now()) => hit(key, w.max, w.windowMs, now);

/** How many hits the key had in the last `windowMs`, without adding one. */
export function recent(key: string, windowMs: number, now = Date.now()): number {
  return (hits.get(key) ?? []).filter((t) => now - t < windowMs).length;
}

/**
 * The client's IP. CLIENT_IP_HEADER names a header a trusted proxy sets to the real address (cf-connecting-ip,
 * x-real-ip). Otherwise the last X-Forwarded-For entry: the one the nearest proxy appended, which the client can't
 * choose. That only holds when the app is reachable through the proxy alone: Next.js keeps an X-Forwarded-For the
 * client sent itself, so an app port open to the internet lets anyone pick their "IP". The docs say to bind it to
 * 127.0.0.1 behind a proxy (docs/reverse-proxy.md).
 */
export function clientIp(h: Headers): string {
  const named = process.env.CLIENT_IP_HEADER?.trim().toLowerCase();
  // "x-forwarded-for" named outright still means the last entry: its first one is whatever the client sent.
  if (named && named !== "x-forwarded-for") return h.get(named)?.split(",")[0].trim() || "unknown";
  const forwarded = h.get("x-forwarded-for");
  return forwarded?.split(",").pop()?.trim() || h.get("x-real-ip") || "unknown";
}
