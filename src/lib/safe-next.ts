/**
 * Where to go after signing in. Only a path on this site: it must start with a single "/" (not "//" or "/\", which
 * browsers read as another host), with no control characters. Anything else, and the sign-in pages themselves, fall
 * back to the admin.
 */
export const DEFAULT_NEXT = "/admin";

export function safeNext(raw: unknown): string {
  if (typeof raw !== "string" || raw.length > 2000) return DEFAULT_NEXT;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\") || /[\u0000-\u001f\u007f\\]/.test(raw)) return DEFAULT_NEXT;
  let url: URL;
  try {
    url = new URL(raw, "http://x.invalid");
  } catch {
    return DEFAULT_NEXT;
  }
  if (url.origin !== "http://x.invalid") return DEFAULT_NEXT;
  if (url.pathname === "/sign-in" || url.pathname.startsWith("/sign-in/")) return DEFAULT_NEXT;
  return url.pathname + url.search + url.hash;
}

/** Set by the proxy on admin requests: the path and query, so the admin layout knows where to come back to. */
export const ADMIN_PATH_HEADER = "x-ductmap-path";

/** `?next=` for a sign-in URL, or nothing when it's the default. */
export function nextQuery(next: string): string {
  return next === DEFAULT_NEXT ? "" : `?next=${encodeURIComponent(next)}`;
}
