"use server";

import { cookies, headers } from "next/headers";
import * as z from "zod";
import { DRAFT_COOKIE, DRAFT_HOURS, draftSchema, finishPath, SLUG_MAX } from "@/lib/signup";
import { mode } from "@/lib/server/instance";
import { LIMITS, type Window } from "@/lib/server/limits";
import { allow, clientIp } from "@/lib/server/rate-limit";
import { currentUser } from "@/lib/server/session";
import { createDraft, isDraftId, openDraft, saveDraft, SignupError, slugStatus, type SlugState } from "@/lib/server/signup";
import { siteInfo, type SiteInfo } from "@/lib/server/site-info";
import { saveImage } from "@/lib/server/uploads";
import type { LinkState } from "@/app/sign-in/actions";
import { writePending } from "@/app/sign-in/pending";
import { emailInput, secure, sendLink } from "@/app/sign-in/send";
import { completeSignup } from "./complete";

/**
 * Server actions behind /start, the cloud's sign-up (prototypes/31-onboarding.html). Nobody is signed in for most of
 * it, so every input is checked with zod and the expensive or abusable ones (new drafts, link checks, website reads,
 * uploads, emails) are rate-limited per IP. Each returns `{ ok: true, ... }` or `{ ok: false, error, field? }` with a
 * sentence the page can show as is.
 */

export type Fail = { ok: false; error: string; field?: string };
type Result<T extends object = object> = ({ ok: true } & T) | Fail;

const SLOW = "That’s a lot of tries in a short time. Wait a few minutes, then try again.";

async function run<R extends { ok: boolean }>(fn: () => Promise<R>): Promise<R | Fail> {
  try {
    if (mode() !== "cloud") return { ok: false, error: "Sign-up is only on Ductmap Cloud." };
    return await fn();
  } catch (error) {
    if (error instanceof SignupError) return { ok: false, error: error.message, field: error.code };
    if (error instanceof z.ZodError) {
      const issue = error.issues[0];
      return { ok: false, error: issue.message, field: issue.path.join(".") };
    }
    console.error("[ductmap] Sign-up step failed:", error);
    return { ok: false, error: "Something went wrong on our side. Try again in a moment." };
  }
}

/** False when this IP made more calls of this kind than the window allows (limits.ts). */
async function allowed(kind: string, w: Window) {
  return allow(`start:${kind}:${clientIp(await headers())}`, w);
}

const draftId = z.string().refine(isDraftId, "That page draft isn’t valid. Start again.");

async function requireOpen(id: unknown) {
  const d = draftId.parse(id);
  const open = await openDraft(d);
  if (!open) throw new SignupError("gone", "This page draft ran out or is already live. Start again.");
  return open;
}

/** The first save (or the first website read or upload) makes the draft; the browser keeps its id in a cookie. */
export async function startDraft(input: unknown): Promise<Result<{ id: string }>> {
  return run(async () => {
    if (!(await allowed("draft", LIMITS.signupDrafts))) return { ok: false as const, error: SLOW };
    const id = await createDraft(draftSchema.parse(input));
    (await cookies()).set(DRAFT_COOKIE, id, { httpOnly: true, sameSite: "lax", secure: await secure(), path: "/", maxAge: DRAFT_HOURS * 3600 });
    return { ok: true as const, id };
  });
}

/** Saves the draft on each Continue. The whole draft is checked every time. */
export async function saveDraftStep(id: string, input: unknown): Promise<Result> {
  return run(async () => {
    await saveDraft(draftId.parse(id), draftSchema.parse(input));
    return { ok: true as const };
  });
}

const slugInput = z.string().trim().toLowerCase().max(SLUG_MAX + 10);

/** Whether a link is free, with free alternatives when it isn't. Signed in, a reserved link may be yours. */
export async function checkSlug(slug: string): Promise<Result<{ slug: string; state: SlugState; alternatives: string[] }>> {
  return run(async () => {
    if (!(await allowed("slug", LIMITS.signupSlugChecks))) return { ok: false as const, error: SLOW };
    const s = slugInput.parse(slug);
    const user = await currentUser();
    return { ok: true as const, slug: s, ...(await slugStatus(s, user?.email ?? null)) };
  });
}

const urlInput = z.string().trim().min(1, "Paste your website first, like harbor.app.").max(500, "That address is too long.");

/** "Fetch": the site's name, tagline, colour and logo (SSRF-guarded in the cloud, see site-info.ts). */
export async function lookupSite(url: string): Promise<Result<{ info: SiteInfo }>> {
  return run(async () => {
    const raw = urlInput.parse(url);
    if (!(await allowed("site", LIMITS.signupSiteLookups))) return { ok: false as const, error: SLOW, field: "url" };
    try {
      return { ok: true as const, info: await siteInfo(raw) };
    } catch (error) {
      const reason = error instanceof Error && error.name !== "TimeoutError" ? error.message : "The site took too long to answer.";
      return { ok: false as const, error: `Couldn’t read that site. ${reason}`, field: "url" };
    }
  });
}

/** A logo for an open draft, through the same checks as every other upload (saveImage). */
export async function uploadStartLogo(form: FormData): Promise<Result<{ url: string }>> {
  return run(async () => {
    await requireOpen(form.get("d"));
    if (!(await allowed("logo", LIMITS.signupLogos))) return { ok: false as const, error: SLOW };
    const file = form.get("file");
    if (!(file instanceof File)) return { ok: false as const, error: "Choose an image.", field: "logo" };
    try {
      return { ok: true as const, url: await saveImage(new Uint8Array(await file.arrayBuffer())) };
    } catch (error) {
      return { ok: false as const, error: (error as Error).message, field: "logo" };
    }
  });
}

/**
 * "Email me a sign-in link" on the account step: the same email as /sign-in (a link and a code), coming back to
 * /start/finish for this draft. Stays on the page: the answer carries `sentAt`.
 */
export async function emailStartLink(_prev: LinkState, form: FormData): Promise<LinkState> {
  const raw = String(form.get("email") ?? "");
  try {
    return await sendStartLink(form, raw);
  } catch (error) {
    console.error("[ductmap] Sign-up email failed:", error);
    return { error: "Something went wrong. Try again in a moment.", email: raw };
  }
}

async function sendStartLink(form: FormData, raw: string): Promise<LinkState> {
  if (mode() !== "cloud") return { error: "Sign-up is only on Ductmap Cloud.", email: raw };
  const parsed = emailInput.safeParse(raw);
  if (!parsed.success) return { error: parsed.error.issues[0].message, email: raw };
  const d = draftId.safeParse(form.get("d"));
  const id = d.success ? d.data : null;
  if (!id || !(await openDraft(id))) return { error: "This page draft ran out. Reload the page to start again.", email: raw };
  const email = parsed.data.toLowerCase();
  if (!(await allowed("email", LIMITS.signupEmails))) return { error: SLOW, email: raw };
  // sendLink applies the same per-address limit as /sign-in, so /start can't be used to flood one inbox either.
  const { sentAt, limited } = await sendLink(email, finishPath(id));
  if (limited) return { error: SLOW, email: raw };
  await writePending({ email, sentAt }, await secure());
  return { error: "", email, sentAt };
}

/**
 * "Put it live" for someone already signed in: makes the board now. A button press, so it works for a draft opened
 * from a link too (where /start/finish asks first).
 */
export async function finishSignup(id: string): Promise<Result<{ href: string }>> {
  return run(async () => {
    const d = draftId.parse(id);
    const user = await currentUser();
    if (!user) return { ok: false as const, error: "Sign in first.", field: "account" };
    const done = await completeSignup(user, d);
    if (!done.ok) return { ok: false as const, error: done.error, field: done.code };
    // A different address from the account step's (not just another #hash), so the browser loads it afresh.
    return { ok: true as const, href: `/start?d=${encodeURIComponent(d)}&live=1#live` };
  });
}
