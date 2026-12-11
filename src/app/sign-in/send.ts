import "server-only";
import { headers } from "next/headers";
import { after } from "next/server";
import * as z from "zod";
import { getAuth } from "@/lib/server/auth";
import { appUrl, mode } from "@/lib/server/instance";
import { LIMITS } from "@/lib/server/limits";
import { allow } from "@/lib/server/rate-limit";
import { nextQuery } from "@/lib/safe-next";
import { COOLDOWN_SECONDS, cooldownLeft } from "./pending";

/**
 * Sending the sign-in email (a link and a 6-digit code), shared by /sign-in and the account step of /start.
 * The email goes out after the response, so the answer takes the same time whether or not the address has an
 * account, and a mail server error can't give it away. Failures are logged on the server.
 */

/** An email address as typed into a sign-in form, with the sentence to show when it isn't one. */
export const emailInput = z
  .string()
  .trim()
  .min(1, "Type your email first.")
  .max(254, "That email is too long.")
  .pipe(z.email("That doesn’t look like an email yet. Check for a typo?"));

// One email per address per 30 seconds, whatever the browser says. In memory: enough for one self-hosted process.
const lastSent = new Map<string, number>();

/**
 * Sends a link that signs in and goes on to `next` (a path from safeNext). `sent` is false inside the cooldown, and
 * `limited` is true when the address already had its sign-in emails for the hour (cloud, limits.ts). Only an email
 * that actually goes out counts toward that limit, so requests the cooldown drops can't use it up and lock the
 * address's owner out.
 */
export async function sendLink(
  email: string,
  next: string,
): Promise<{ sentAt: number; sent: boolean; limited?: boolean }> {
  // One spelling per address, so a different casing can't dodge the cooldown or the limit.
  email = email.trim().toLowerCase();
  const now = Date.now();
  const last = lastSent.get(email);
  if (last && cooldownLeft(last, now) > 0) return { sentAt: last, sent: false };
  if (mode() === "cloud" && !allow(`signin-address:${email}`, LIMITS.signInEmailsPerAddress, now)) {
    return { sentAt: last ?? now, sent: false, limited: true };
  }
  lastSent.set(email, now);
  for (const [k, t] of lastSent) if (now - t > COOLDOWN_SECONDS * 1000) lastSent.delete(k);

  const h = new Headers(await headers());
  const q = nextQuery(next);
  after(async () => {
    try {
      const auth = await getAuth();
      await auth.api.signInMagicLink({
        body: { email, callbackURL: next, errorCallbackURL: `/sign-in/expired${q}` },
        headers: h,
      });
    } catch (error) {
      console.error(`[ductmap] Couldn’t send the sign-in email to ${email}:`, error);
    }
  });
  return { sentAt: now, sent: true };
}

/** Whether cookies set now should be Secure. */
export async function secure() {
  return appUrl().startsWith("https://") || (await headers()).get("x-forwarded-proto") === "https";
}
