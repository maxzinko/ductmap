import { cookies } from "next/headers";
import { revalidateTag } from "next/cache";
import { connection, NextResponse } from "next/server";
import { boardForHost } from "@/lib/board";
import { appUrl } from "@/lib/server/instance";
import type { VisitorAction } from "@/db/schema";
import { confirmLink, linkAction, VISITOR_COOKIE, visitorCookie, VisitorError } from "@/lib/server/visitors";

/**
 * The link in a visitor's confirmation email. It confirms the email, runs what they asked for (vote, post,
 * subscribe), remembers this browser and lands them back on the board with a note to show:
 * `?confirmed=vote|post|subscribe`, or `?link=expired` when the link ran out or was used.
 *
 * Opening the link (GET) doesn't confirm by itself: mail security scanners open every link to check it, and would
 * use it up. The page posts itself with one line of script (scanners don't run it), with a button as fallback.
 */
export async function GET(request: Request) {
  await connection();
  const t = new URL(request.url).searchParams.get("t") ?? "";
  const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Confirming…</title></head>` +
      `<body style="font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0">` +
      `<form method="post" action="/v/confirm"><input type="hidden" name="t" value="${esc(t)}"><p>Confirming your email…</p><button type="submit">Continue</button></form>` +
      `<script>document.forms[0].submit()</script></body></html>`,
    { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer" } },
  );
}

export async function POST(request: Request) {
  await connection();
  const url = new URL(request.url);
  const form = await request.formData();
  const host = (request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? url.host).split(",")[0].trim().toLowerCase();
  const back = (path: string) => NextResponse.redirect(new URL(path, `${url.protocol}//${host}`), 303);

  const board = await boardForHost(host);
  // A suspended board takes nothing new; its page says it isn't available.
  if (!board || board.suspendedAt) return back("/");
  const link = String(form.get("t") ?? "");
  try {
    const done = await confirmLink(board, link);
    const secure = url.protocol === "https:" || request.headers.get("x-forwarded-proto") === "https" || appUrl().startsWith("https://");
    (await cookies()).set(VISITOR_COOKIE, await visitorCookie(done.visitorId, board.id), {
      httpOnly: true,
      sameSite: "lax",
      secure,
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });
    revalidateTag(`board:${board.id}`, "max");
    const r = done.result;
    if (r.kind === "post") return back(`/requests?confirmed=post&request=${r.requestId}`);
    if (r.kind === "subscribe") return back(`/changelog?confirmed=subscribe&digest=${r.changelog}`);
    if (r.kind === "vote") return back(r.target === "request" ? `/requests?confirmed=vote&request=${r.id}` : `/?confirmed=vote&item=${r.id}`);
    return back("/?confirmed=signin");
  } catch (error) {
    if (error instanceof VisitorError) return back(expiredPath(await linkAction(board, link)));
    throw error;
  }
}

/** Where a link that ran out lands: the page of what it was for, which offers a fresh one (prototype 38 #expired-link/vote). */
function expiredPath(action: VisitorAction | null) {
  if (action?.kind === "vote") return action.target === "request" ? `/requests?link=expired&request=${action.id}` : `/?link=expired&item=${action.id}`;
  if (action?.kind === "post") return "/requests?link=expired&for=post";
  if (action?.kind === "subscribe") return "/changelog?link=expired&for=subscribe";
  return "/?link=expired";
}
