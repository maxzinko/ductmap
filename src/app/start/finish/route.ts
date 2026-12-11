import { cookies, headers } from "next/headers";
import { connection, NextResponse } from "next/server";
import { DRAFT_COOKIE } from "@/lib/signup";
import { getAuth } from "@/lib/server/auth";
import { appUrl, mode } from "@/lib/server/instance";
import { isDraftId } from "@/lib/server/signup";
import { completeSignup, failedPath } from "../complete";

/**
 * Where GitHub, Google and the sign-in link (or code) come back to after "Save your page": makes the board from the
 * draft and opens the live step. Opening it twice finds the same board (see finishDraft).
 *
 * It only acts for the browser that built the draft (it has the draft cookie). Anyone else lands on the account step
 * and confirms with "Put it live": the email link opened on another device, but also a signed-in person sent here by
 * another site with someone else's draft, which must never become a board on their account without them asking.
 */
export async function GET(request: Request) {
  await connection();
  if (mode() !== "cloud") return new NextResponse(null, { status: 404 });
  const go = (path: string) => NextResponse.redirect(new URL(path, appUrl()), 303);

  const draftId = new URL(request.url).searchParams.get("d");
  if (!isDraftId(draftId)) return go("/start");
  const account = `/start?d=${encodeURIComponent(draftId)}#account`;

  const auth = await getAuth();
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return go(account);
  if ((await cookies()).get(DRAFT_COOKIE)?.value !== draftId) return go(account);

  const { id, name, email, image } = session.user;
  const done = await completeSignup({ id, name, email, image: image ?? null }, draftId);
  return go(done.ok ? `/start?d=${encodeURIComponent(draftId)}#live` : failedPath(draftId, done.code));
}
