import { NextResponse, type NextRequest } from "next/server";
import { getSessionCookie } from "better-auth/cookies";
import { db } from "@/db";
import { findBoard } from "@/lib/board";
import { hostCache, hostTtl } from "@/lib/host-cache";
import { ADMIN_PATH_HEADER } from "@/lib/safe-next";

/**
 * Public board pages are served per host: `roadmap.harbor.app/requests` renders
 * `/s/roadmap.harbor.app/requests`. The page then finds the board for that host (see lib/board.ts).
 * Everything else (API, assets) passes through untouched; the admin only gets a quick signed-in check (see admin()).
 *
 * A self-hosted instance that hasn't finished setup sends its public pages to /setup instead, so a fresh
 * `docker compose up` opens on the wizard rather than an empty page.
 *
 * Misses are sorted out here, so they get a real 404 status. Board pages stream (the frame first, the board after),
 * and once a response has started its status can't change, so a 404 found while rendering a board page could only be
 * shown, not sent. Instead:
 * - a path that isn't one of the board's pages goes to app/s404/[host], whose 404 is decided while prerendering
 *   (the board's frame streams in around it);
 * - a host with no board goes to an address no route matches, which is the static Ductmap 404 (app/not-found.tsx);
 * - a suspended board's pages (boards.suspended_at, scripts/suspend-board.mts) go to app/unavailable, a static 404 that
 *   says only "This page isn't available".
 */

// Setup finishes once; after that this process doesn't ask again, unless the board is gone (see proxy()).
let setupDone = process.env.DUCTMAP_MODE === "cloud";

async function needsSetup(recheck = false) {
  if (recheck && process.env.DUCTMAP_MODE !== "cloud") setupDone = false;
  if (setupDone) return false;
  try {
    const row = await db.query.instance.findFirst({ columns: { setupCompletedAt: true } });
    setupDone = !!row?.setupCompletedAt;
  } catch {
    // Database not reachable or not migrated yet: the wizard's server check explains what's wrong.
  }
  return !setupDone;
}

/** The public pages under app/s/[host], and the changelog feed. Anything else under the matcher is a board 404. */
const BOARD_PAGES = new Set(["/", "/requests", "/changelog", "/changelog.rss"]);

// Whether a host has a board, the board's live custom domain and whether it's suspended, remembered for a little while (lib/host-cache.ts) so
// the proxy doesn't query on every request.
async function lookup(host: string) {
  const hit = hostCache.get(host);
  if (hit && Date.now() - hit.at < hostTtl(hit)) return hit;
  // If the database is down, let the page say so, but keep what we last knew about the host: a suspended board stays
  // down, and its cached pages aren't served again, through a failed lookup.
  let found = { board: hit?.board ?? true, domain: hit?.domain ?? null, suspended: hit?.suspended ?? false };
  try {
    const b = await findBoard(host);
    found = { board: !!b, domain: b?.customDomain ?? null, suspended: !!b?.suspendedAt };
  } catch {}
  if (hostCache.size > 1000) hostCache.clear();
  const entry = { ...found, at: Date.now() };
  hostCache.set(host, entry);
  return entry;
}
/** Where a suspended board's pages go: a 404 that doesn't name the board or say why. */
const UNAVAILABLE = "/unavailable";

const under = (pathname: string, base: string) => pathname === base || pathname.startsWith(`${base}/`);
/** Pages for the team (sign-in, sign-up, invites, setup, the admin), as opposed to a board's public pages. */
const TEAM_PAGES = ["/admin", "/sign-in", "/invite", "/setup", "/start"];
/** Ductmap's own site in the cloud (app/(site)): the home page, pricing, the legal pages and the abuse report form, on the app's host only. */
const SITE_PAGES = new Set(["/", "/pricing", "/privacy", "/terms", "/dpa", "/report"]);
/** Pages only the cloud has. A self-hosted instance answers them with the 404 (its / is the board). */
const CLOUD_ONLY = ["/start", "/deleted", "/pricing", "/privacy", "/terms", "/dpa", "/report"];

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  // Nobody should reach the internal /s/... and /s404/... routes directly.
  if (/^\/s(404)?(\/|$)/.test(pathname)) return new NextResponse(null, { status: 404 });
  // A proxy chain can list several hosts; the first is the one the visitor asked for.
  const host = (request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "localhost").split(",")[0].trim().toLowerCase() || "localhost";
  if (process.env.DUCTMAP_MODE === "cloud") return cloud(request, host);
  if (under(pathname, "/api/auth") || under(pathname, "/api/mcp") || under(pathname, "/api/stripe")) return NextResponse.next();

  // Sign-up (/start) and the cloud's own site are the cloud's; a self-hosted instance starts with /setup.
  if (CLOUD_ONLY.some((p) => under(pathname, p))) return NextResponse.rewrite(new URL("/_ductmap/not-found", request.url));
  if (under(pathname, "/admin")) return admin(request);
  if (TEAM_PAGES.some((p) => under(pathname, p))) return NextResponse.next();

  if (await needsSetup()) return NextResponse.redirect(new URL("/setup", request.url), 307);

  const url = request.nextUrl.clone();
  const rest = pathname === "/" ? "" : pathname;
  const found = await lookup(host);
  if (!found.board) {
    // A self-hosted instance whose board was deleted (Settings → Data) is back to first-run setup.
    if (await needsSetup(true)) return NextResponse.redirect(new URL("/setup", request.url), 307);
    url.pathname = "/_ductmap/no-board";
  }
  else if (found.suspended) url.pathname = UNAVAILABLE;
  else url.pathname = `/${BOARD_PAGES.has(pathname) ? "s" : "s404"}/${encodeURIComponent(host)}${rest}`;
  return NextResponse.rewrite(url);
}

/**
 * The cloud splits the team from the visitors by domain (APP_URL is ductmap.com, boards live on
 * `<slug>.<ROOT_DOMAIN>` or their own domain):
 * - On the app's host: the home page, pricing, privacy and terms (Ductmap's own site), sign-in, sign-up (/start), invites and the
 *   admin for every board. Board pages don't exist there.
 * - On a board's host: its public pages. Team pages redirect to the app's host, so team sessions never live on a
 *   domain that serves customer content.
 * - A board's own domain counts as its host only once it's live (src/lib/server/domains.ts); from then on its free
 *   `<slug>.<ROOT_DOMAIN>` link redirects there.
 * There's no setup wizard in the cloud.
 */
async function cloud(request: NextRequest, host: string) {
  const { pathname, search } = request.nextUrl;
  const app = new URL(process.env.APP_URL ?? "http://localhost:3000");
  const appHost = app.host.toLowerCase();
  if (under(pathname, "/setup")) return new NextResponse(null, { status: 404 });

  // Team sign-in happens on the app's host only, so no board's domain can ever hold a team session.
  // The agents' MCP server (/api/mcp) and Stripe's webhook (/api/stripe) are the app's too: never on a board's domain.
  const api = under(pathname, "/api/auth") || under(pathname, "/api/mcp") || under(pathname, "/api/stripe");
  if (api && host !== appHost) return new NextResponse(null, { status: 404 });
  if (host === `www.${appHost}`) return NextResponse.redirect(new URL(pathname + search, app), 308);
  if (host === appHost) {
    if (api) return NextResponse.next();
    if (under(pathname, "/admin")) return admin(request);
    if (TEAM_PAGES.some((p) => under(pathname, p))) return NextResponse.next();
    // "Board deleted" (Settings → Data → Delete) is only ever on the app's host; a board's host answers it with a 404.
    if (under(pathname, "/deleted")) return NextResponse.next();
    if (SITE_PAGES.has(pathname)) return NextResponse.next();
    return NextResponse.rewrite(new URL("/_ductmap/not-found", request.url));
  }

  if (TEAM_PAGES.some((p) => under(pathname, p))) return NextResponse.redirect(new URL(pathname + search, app), 307);
  // "Report" lives on the app's host; from a board's host it goes there with the board's address filled in.
  if (pathname === "/report") return NextResponse.redirect(new URL(`/report?board=${encodeURIComponent(host)}`, app), 307);
  const board = await lookup(host);
  // Before the custom domain's redirect, so neither address shows anything.
  if (board.board && board.suspended) return NextResponse.rewrite(new URL(UNAVAILABLE, request.url));
  // A board whose own domain is live: its free link (`<slug>.<ROOT_DOMAIN>`) sends visitors there, same path. Only
  // reads (a form posted from a page loaded just before doesn’t lose its body). Temporary, and remembered for a
  // minute by the browser alone, so a disconnected or broken domain gives the free link back within a minute, and
  // search engines and feed readers keep the free link as the address that lasts.
  const root = process.env.ROOT_DOMAIN;
  const bare = host.replace(/:\d+$/, "");
  if (board.domain && board.domain !== bare && root && bare.endsWith(`.${root}`) && (request.method === "GET" || request.method === "HEAD")) {
    const to = NextResponse.redirect(`https://${board.domain}${pathname}${search}`, 307);
    to.headers.set("cache-control", "private, max-age=60");
    return to;
  }
  const url = request.nextUrl.clone();
  const rest = pathname === "/" ? "" : pathname;
  url.pathname = board.board ? `/${BOARD_PAGES.has(pathname) ? "s" : "s404"}/${encodeURIComponent(host)}${rest}` : "/_ductmap/no-board";
  return NextResponse.rewrite(url);
}

/**
 * The admin: no session cookie at all goes straight to sign-in (a real redirect, before anything renders) and comes
 * back to the same page. Whether the session is valid is checked by the admin layout, as always.
 */
function admin(request: NextRequest) {
  const target = request.nextUrl.pathname + request.nextUrl.search;
  if (!getSessionCookie(request, { cookiePrefix: "ductmap" })) {
    return NextResponse.redirect(new URL(`/sign-in?next=${encodeURIComponent(target)}`, request.url), 307);
  }
  const headers = new Headers(request.headers);
  headers.set(ADMIN_PATH_HEADER, target);
  return NextResponse.next({ request: { headers } });
}

export const config = {
  // The public board routes, the team pages (the admin's sign-in check; the cloud keeps them on the app's host) and
  // the cloud's own pages (a 404 when self-hosted, and on a board's host).
  // Sign-in's API, the MCP server and Stripe's webhook are matched so the cloud keeps them on the app's host. The rest of the API, Next
  // internals and files with an extension are left alone.
  matcher: [
    "/",
    "/requests/:path*",
    "/changelog/:path*",
    "/changelog.rss",
    "/roadmap/:path*",
    "/s/:path*",
    "/s404/:path*",
    "/admin",
    "/admin/:path*",
    "/sign-in/:path*",
    "/invite/:path*",
    "/setup/:path*",
    "/start",
    "/start/:path*",
    "/deleted",
    "/deleted/:path*",
    "/pricing",
    "/pricing/:path*",
    "/privacy",
    "/privacy/:path*",
    "/terms",
    "/terms/:path*",
    "/dpa",
    "/dpa/:path*",
    "/report",
    "/report/:path*",
    "/api/auth/:path*",
    "/api/mcp",
    "/api/mcp/:path*",
    "/api/stripe/:path*",
  ],
};
