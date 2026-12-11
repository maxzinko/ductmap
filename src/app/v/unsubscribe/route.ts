import { connection, NextResponse } from "next/server";
import { boardForHost } from "@/lib/board";
import { unsubscribeAll, visitorFromPrefToken } from "@/lib/server/visitors";

/**
 * Unsubscribe links in visitor emails.
 * - POST is the one-click unsubscribe mail apps send for `List-Unsubscribe-Post: List-Unsubscribe=One-Click`
 *   (RFC 8058): it unsubscribes and answers 200, no page.
 * - GET (someone clicking the link) shows the confirmation page with Undo (/v/unsubscribed), which unsubscribes.
 */
async function visitor(request: Request) {
  const url = new URL(request.url);
  const host = (request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? url.host).split(",")[0].trim().toLowerCase();
  const board = await boardForHost(host);
  const token = url.searchParams.get("t");
  const v = board ? await visitorFromPrefToken(token, board.id) : null;
  return { url, host, board, token, v };
}

export async function POST(request: Request) {
  await connection();
  const { board, v } = await visitor(request);
  if (board && v) await unsubscribeAll(board, v.id);
  return new Response(null, { status: 200 }); // same answer either way
}

export async function GET(request: Request) {
  await connection();
  const { url, host, token } = await visitor(request);
  return NextResponse.redirect(new URL(`/v/unsubscribed?t=${encodeURIComponent(token ?? "")}`, `${url.protocol}//${host}`), 303);
}
