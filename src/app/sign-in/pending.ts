import "server-only";
import { cookies } from "next/headers";
import { LINK_MINUTES } from "@/lib/server/auth";

/**
 * The sign-in in progress, in a short-lived cookie on this browser: which address the link went to and when. The
 * check-email and code pages read it (so the address never sits in a URL), the code is checked against it, and the
 * resend cooldown survives a reload. It proves nothing: it only remembers what this browser typed.
 */

const COOKIE = "ductmap.signin";
export const COOLDOWN_SECONDS = 30;

export type Pending = { email: string; sentAt: number };

export async function readPending(): Promise<Pending | null> {
  const raw = (await cookies()).get(COOKIE)?.value;
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<Pending>;
    return typeof v.email === "string" && typeof v.sentAt === "number" ? { email: v.email, sentAt: v.sentAt } : null;
  } catch {
    return null;
  }
}

/** Only from a server action. */
export async function writePending(p: Pending, secure: boolean) {
  (await cookies()).set(COOKIE, JSON.stringify(p), {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    // a little longer than the link, so "this code has expired" can still name the address
    maxAge: LINK_MINUTES * 60 * 3,
  });
}

export async function clearPending() {
  (await cookies()).delete(COOKIE);
}

/** Seconds until another email may go out (0 = now). */
export const cooldownLeft = (sentAt: number, now = Date.now()) => Math.max(0, Math.ceil((sentAt + COOLDOWN_SECONDS * 1000 - now) / 1000));
