import { NextResponse } from "next/server";
import { z } from "zod";
import { rememberBoard } from "@/lib/server/admin";
import { appUrl } from "@/lib/server/instance";
import { currentUser, roleOn } from "@/lib/server/session";
import { DEFAULT_NEXT, safeNext } from "@/lib/safe-next";

/**
 * A link into the admin for one board, for the team's emails (`adminLink` in src/lib/server/notify.ts):
 * `/admin/open?board=<id>&to=/admin/requests?request=<id>`. The admin shows the browser's current board, so for
 * someone on several boards it first makes `board` the current one, the way the board switcher does (checked
 * membership, then the same cookie), and then opens `to`. A board they aren't on changes nothing; `to` must be a page
 * in the admin. Signed out, the proxy sends them to sign in and back here.
 */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const next = safeNext(params.get("to"));
  const path = new URL(next, "http://x.invalid").pathname;
  const to = (path === "/admin" || path.startsWith("/admin/")) && path !== "/admin/open" ? next : DEFAULT_NEXT;
  const board = z.uuid().safeParse(params.get("board"));
  const user = await currentUser();
  if (user && board.success && (await roleOn(user.id, board.data))) await rememberBoard(board.data);
  return NextResponse.redirect(`${appUrl()}${to}`, 303);
}
