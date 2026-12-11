"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { isAPIError } from "better-auth/api";
import { getAuth, signInMethods } from "@/lib/server/auth";
import { mode } from "@/lib/server/instance";
import { LIMITS } from "@/lib/server/limits";
import { allow, clientIp } from "@/lib/server/rate-limit";
import { nextQuery, safeNext } from "@/lib/safe-next";
import { clearPending, cooldownLeft, readPending, writePending } from "./pending";
import { emailInput, secure, sendLink } from "./send";
import { DELETED_COOKIE, DELETED_PATH } from "@/lib/deleted-board";

/**
 * Server actions behind /sign-in. The page never learns whether an address has an account: asking for a link always
 * ends on "check your email", the email goes out after the response (see send.ts), and a code for an address with no
 * account is just "doesn't match". Failures are logged on the server.
 */

/** A form's answer: an error to show, or (forms that stay on the page, like /start) `sentAt` once the email went. */
export type LinkState = { error: string; email: string; sentAt?: number } | null;

/**
 * In the cloud anyone can ask for a sign-in email (asking is how you sign up), so each IP gets a few an hour
 * (limits.ts). Each address gets a few too, counted in sendLink only when an email goes out. Self-hosted instances
 * only email their own team.
 */
async function ipAllowed() {
  if (mode() !== "cloud") return true;
  return allow(`signin-email:${clientIp(await headers())}`, LIMITS.signInEmailsPerIp);
}
const TOO_MANY = "That’s a lot of sign-in emails from here. Try again in a few minutes.";

/** The sign-in and expired-link forms: send a link (and code), then show "check your email". */
export async function requestLink(_prev: LinkState, form: FormData): Promise<LinkState> {
  const raw = String(form.get("email") ?? "");
  const next = safeNext(form.get("next"));
  const parsed = emailInput.safeParse(raw);
  if (!parsed.success) return { error: parsed.error.issues[0].message, email: raw };
  const email = parsed.data.toLowerCase();
  if (!(await ipAllowed())) return { error: TOO_MANY, email: raw };
  const { sentAt, limited } = await sendLink(email, next);
  if (limited) return { error: TOO_MANY, email: raw };
  await writePending({ email, sentAt }, await secure());
  redirect(`/sign-in/check-email${nextQuery(next)}`);
}

export type ResendResult = { ok: true; sentAt: number } | { ok: false; wait: number } | { ok: false; restart: true };

/** "Send it again" and "Email me a new code": a fresh email to the address this browser asked for. */
export async function resend(rawNext: string): Promise<ResendResult> {
  const pending = await readPending();
  // The cookie isn't signed: only an address that passes the form's check gets an email.
  if (!pending || !emailInput.safeParse(pending.email).success) return { ok: false, restart: true };
  if (!(await ipAllowed())) return { ok: false, wait: 600 };
  const { sentAt, sent, limited } = await sendLink(pending.email, safeNext(rawNext));
  if (limited) return { ok: false, wait: 600 };
  if (!sent) return { ok: false, wait: cooldownLeft(sentAt) };
  await writePending({ email: pending.email, sentAt }, await secure());
  return { ok: true, sentAt };
}

export type CodeResult = { ok: true; next: string } | { ok: false; reason: "invalid" | "expired" | "too-many" | "restart" };

/** The 6-digit code from the same email. Signs in on this browser (nextCookies sets the session cookie). */
export async function verifyCode(code: string, rawNext: string): Promise<CodeResult> {
  const pending = await readPending();
  if (!pending) return { ok: false, reason: "restart" };
  const otp = code.replace(/\D/g, "");
  if (otp.length !== 6) return { ok: false, reason: "invalid" };
  try {
    const auth = await getAuth();
    await auth.api.signInEmailOTP({ body: { email: pending.email, otp }, headers: await headers() });
  } catch (error) {
    if (isAPIError(error)) {
      const code = (error.body as { code?: string } | undefined)?.code;
      if (code === "OTP_EXPIRED") return { ok: false, reason: "expired" };
      if (code === "TOO_MANY_ATTEMPTS") return { ok: false, reason: "too-many" };
      if (code === "INVALID_OTP") return { ok: false, reason: "invalid" };
    }
    console.error("[ductmap] Code sign-in failed:", error);
    return { ok: false, reason: "invalid" };
  }
  await clearPending();
  return { ok: true, next: safeNext(rawNext) };
}

/**
 * GitHub or Google: off to the provider, back to `next` (or, with ?error=, to /sign-in or to `rawBack` if it goes
 * wrong).
 */
export async function signInWith(provider: "github" | "google", rawNext: string, rawBack?: string): Promise<{ error: string }> {
  const next = safeNext(rawNext);
  const back = rawBack === undefined ? `/sign-in${nextQuery(next)}` : safeNext(rawBack);
  const methods = await signInMethods();
  if (!methods[provider]) return { error: "That sign-in method isn’t set up here. Use your email." };
  let url: string | undefined;
  try {
    const auth = await getAuth();
    const res = await auth.api.signInSocial({
      body: { provider, callbackURL: next, errorCallbackURL: back },
      headers: await headers(),
    });
    url = res.url;
  } catch (error) {
    console.error(`[ductmap] Couldn’t start ${provider} sign-in:`, error);
  }
  if (!url) return { error: "Couldn’t reach that sign-in method. Try again, or use your email." };
  redirect(url);
}

export async function signOut() {
  try {
    const auth = await getAuth();
    await auth.api.signOut({ headers: await headers() });
  } catch (error) {
    console.error("[ductmap] Sign-out failed:", error);
  }
  // The "board deleted" screen's note goes too, so the next person on this browser never sees it.
  (await cookies()).delete({ name: DELETED_COOKIE, path: DELETED_PATH });
  redirect("/sign-in");
}
