import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db, schema } from "@/db";
import { rememberBoard } from "@/lib/server/admin";
import { applyCheckout, billingOn, checkoutSession } from "@/lib/server/billing";
import { appUrl } from "@/lib/server/instance";
import { currentUser } from "@/lib/server/session";

/**
 * Where Stripe Checkout sends the owner back (`success_url`; app host only, see src/proxy.ts). Stores the new
 * subscription now rather than waiting for the webhook, refreshes the board's cached pages, and lands on Settings →
 * Plan & billing with `?checkout=done` (welcome: the board pays through this session) or `?checkout=pending` (still
 * processing; the webhook finishes it). The session is fetched once.
 * Only the board's owner gets the session applied; anyone else just lands on Settings.
 */
export async function GET(request: Request) {
  const settings = (checkout?: "done" | "pending") => NextResponse.redirect(`${appUrl()}/admin/settings${checkout ? `?checkout=${checkout}` : ""}#billing`, 303);
  if (!billingOn()) return new Response("Not found", { status: 404 });
  const sessionId = new URL(request.url).searchParams.get("session_id") ?? "";
  const user = await currentUser();
  if (!user) return NextResponse.redirect(`${appUrl()}/sign-in?next=${encodeURIComponent("/admin/settings#billing")}`, 303);
  const session = await checkoutSession(sessionId);
  // Stripe didn't answer: the payment may well have gone through, and the webhook will say so.
  if (session === "error") return settings("pending");
  const boardId = session?.client_reference_id;
  if (!session || !boardId) return settings();
  const owner = await db.query.members.findFirst({
    where: and(eq(schema.members.boardId, boardId), eq(schema.members.userId, user.id), eq(schema.members.role, "owner")),
    columns: { boardId: true },
  });
  if (!owner) return settings();
  const result = await applyCheckout(boardId, session);
  await rememberBoard(boardId);
  return settings(result === "done" ? "done" : "pending");
}
