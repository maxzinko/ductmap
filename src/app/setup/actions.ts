"use server";

import { cookies, headers } from "next/headers";
import { updateTag } from "next/cache";
import * as z from "zod";
import type { BoardSettings } from "@/db/schema";
import { getAuth } from "@/lib/server/auth";
import { runChecks, type Check } from "@/lib/server/checks";
import { testEmail } from "@/lib/server/emails";
import { appUrl, emailConfig, extras, instanceName, saveEmail, saveExtras, updateInstance, type Smtp } from "@/lib/server/instance";
import { testSmtp, type SmtpFailure } from "@/lib/server/mail";
import { firstBoard, guardOwner, guardToken, openedHost, SetupError, upsertBoard } from "@/lib/server/setup";
import { SETUP_COOKIE, tokenMatches } from "@/lib/server/setup-token";
import { siteInfo, type SiteInfo } from "@/lib/server/site-info";
import { saveImage } from "@/lib/server/uploads";

/**
 * Server actions behind the setup wizard. Each returns `{ ok: true, ... }` or `{ ok: false, error, field? }` with
 * a sentence the page can show as is. Access is checked in src/lib/server/setup.ts.
 */

export type Fail = { ok: false; error: string; field?: string };
type Result<T extends object = object> = ({ ok: true } & T) | Fail;

async function run<R extends { ok: boolean }>(fn: () => Promise<R>): Promise<R | Fail> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof SetupError) return { ok: false, error: error.message };
    if (error instanceof z.ZodError) {
      const issue = error.issues[0];
      return { ok: false, error: issue.message, field: issue.path.join(".") };
    }
    console.error("[ductmap] Setup step failed:", error);
    return { ok: false, error: error instanceof Error ? error.message : "Something went wrong. The server log has details." };
  }
}

/* ---------- 1. Server ---------- */

export async function unlock(token: string): Promise<Result> {
  return run(async () => {
    if (!(await tokenMatches(token))) {
      return { ok: false, error: "That isn’t the token in the server log. It changes each time the app starts.", field: "token" };
    }
    const secure = appUrl().startsWith("https://") || (await headers()).get("x-forwarded-proto") === "https";
    (await cookies()).set(SETUP_COOKIE, token.trim(), { httpOnly: true, sameSite: "lax", secure, path: "/", maxAge: 60 * 60 * 24 });
    return { ok: true };
  });
}

export async function checkServer(): Promise<Result<{ checks: Check[] }>> {
  return run(async () => {
    await guardToken();
    return { ok: true, checks: await runChecks(await openedHost()) };
  });
}

/* ---------- 2. Owner ---------- */

const ownerInput = z.object({
  name: z.string().trim().min(1, "Add your name.").max(80, "That name is too long."),
  email: z.email("That doesn’t look like an email address.").max(254),
});

export async function createOwner(input: { name: string; email: string }): Promise<Result<{ owner: { name: string; email: string } }>> {
  return run(async () => {
    await guardToken();
    const body = ownerInput.parse(input);
    const auth = await getAuth();
    const owner = await auth.api.setupOwner({ body, headers: await headers() });
    return { ok: true, owner: { name: owner.name, email: owner.email } };
  });
}

/* ---------- 3. Product ---------- */

export async function lookupWebsite(url: string): Promise<Result<{ info: SiteInfo }>> {
  return run(async () => {
    await guardOwner();
    try {
      return { ok: true, info: await siteInfo(url) };
    } catch (error) {
      const reason = error instanceof Error && error.name !== "TimeoutError" ? error.message : "The site took too long to answer.";
      return { ok: false, error: `Couldn’t read that site. ${reason}`, field: "websiteUrl" };
    }
  });
}

export async function uploadLogo(form: FormData): Promise<Result<{ url: string }>> {
  return run(async () => {
    await guardOwner();
    const file = form.get("file");
    if (!(file instanceof File)) return { ok: false, error: "Choose an image.", field: "logo" };
    try {
      return { ok: true, url: await saveImage(new Uint8Array(await file.arrayBuffer())) };
    } catch (error) {
      return { ok: false, error: (error as Error).message, field: "logo" };
    }
  });
}

const productInput = z.object({
  name: z.string().trim().min(1, "Add your product’s name.").max(60, "Keep the name under 60 characters."),
  tagline: z.string().trim().max(140, "Keep the tagline under 140 characters.").nullable(),
  websiteUrl: z.url({ protocol: /^https?$/, error: "Use a full address, like https://harbor.app." }).nullable(),
  brandColor: z.string().regex(/^#[0-9a-f]{6}$/i, "Pick a colour."),
  logoUrl: z.string().regex(/^\/uploads\/[0-9a-f-]{36}\.\w+$/).nullable(),
  sections: z
    .object({ roadmap: z.boolean(), requests: z.boolean(), changelog: z.boolean() })
    .refine((s) => s.roadmap || s.requests || s.changelog, "Keep at least one section on."),
});

export async function saveProduct(input: {
  name: string;
  tagline: string | null;
  websiteUrl: string | null;
  brandColor: string;
  logoUrl: string | null;
  sections: BoardSettings["sections"];
}): Promise<Result<{ publicUrl: string }>> {
  return run(async () => {
    const owner = await guardOwner();
    const data = productInput.parse({ ...input, tagline: input.tagline || null, websiteUrl: input.websiteUrl || null });
    const boardId = await upsertBoard(owner, { ...data, brandColor: data.brandColor.toLowerCase() });
    updateTag("boards");
    updateTag(`board:${boardId}`);
    return { ok: true, publicUrl: appUrl() };
  });
}

/* ---------- 4. Email ---------- */

const smtpInput = z.object({
  provider: z.enum(["resend", "postmark", "mailgun", "ses", "other"]),
  host: z.string().trim().min(1, "Add the SMTP server.").max(253),
  port: z.coerce.number().int().min(1, "Use a port between 1 and 65535.").max(65535, "Use a port between 1 and 65535."),
  security: z.enum(["starttls", "tls", "none"]),
  user: z.string().trim().max(254),
  password: z.string().max(1024),
  from: z.string().trim().min(3, "Add the address emails come from.").max(254),
});

/** Keeps the stored password when the form leaves it blank (the page never receives it back). */
async function withStoredPassword(smtp: Smtp): Promise<Smtp> {
  if (smtp.password) return smtp;
  const stored = (await emailConfig()).smtp;
  return stored && stored.host === smtp.host && stored.user === smtp.user ? { ...smtp, password: stored.password } : smtp;
}

export async function sendTestEmail(
  input: Smtp,
  to: string,
): Promise<{ ok: true } | (Fail & { kind?: SmtpFailure; reply?: string })> {
  return run(async () => {
    await guardOwner();
    const smtp = await withStoredPassword(smtpInput.parse(input));
    const address = z.email("Send the test to a real address.").parse(to);
    const result = await testSmtp(smtp, address, testEmail({ instance: await instanceName() }));
    return result.ok ? { ok: true } : { ok: false, error: "The test email didn’t go out.", kind: result.kind, reply: result.reply };
  });
}

export async function saveEmailSettings(input: Smtp): Promise<Result> {
  return run(async () => {
    await guardOwner();
    await saveEmail(await withStoredPassword(smtpInput.parse(input)));
    return { ok: true };
  });
}

export async function skipEmail(): Promise<Result> {
  return run(async () => {
    await guardOwner();
    await saveEmail(null, { skipped: true });
    return { ok: true };
  });
}

/* ---------- 5. Extras ---------- */

export async function testGeminiKey(key: string): Promise<Result> {
  return run(async () => {
    await guardOwner();
    const k = key.trim();
    if (!/^AIza[0-9A-Za-z_-]{20,}$/.test(k)) return { ok: false, error: "Gemini keys start with AIza.", field: "geminiKey" };
    const res = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", {
      headers: { "x-goog-api-key": k },
      signal: AbortSignal.timeout(8000),
    }).catch(() => null);
    if (!res) return { ok: false, error: "Couldn’t reach Google from this server.", field: "geminiKey" };
    if (!res.ok) return { ok: false, error: "Google didn’t accept that key.", field: "geminiKey" };
    return { ok: true };
  });
}

const oauthInput = z
  .object({ clientId: z.string().trim().min(1, "Add the client ID."), clientSecret: z.string().trim().min(1, "Add the client secret.") })
  .nullable()
  .optional();

/** `null` turns one off; leaving it out keeps it as it is. A blank secret keeps the stored one. */
export async function saveExtrasSettings(input: {
  github?: { clientId: string; clientSecret: string } | null;
  google?: { clientId: string; clientSecret: string } | null;
  geminiKey?: string | null;
}): Promise<Result> {
  return run(async () => {
    await guardOwner();
    const current = await extras();
    const keep = (p: "github" | "google", v: { clientId: string; clientSecret: string } | null | undefined) => {
      if (v && !v.clientSecret && current[p]?.clientId === v.clientId.trim()) return undefined;
      return v === undefined ? undefined : oauthInput.parse(v);
    };
    await saveExtras({
      github: keep("github", input.github),
      google: keep("google", input.google),
      geminiKey: input.geminiKey === undefined ? undefined : input.geminiKey?.trim() || null,
    });
    return { ok: true };
  });
}

/* ---------- Done ---------- */

export async function finishSetup(): Promise<Result<{ adminUrl: string; publicUrl: string }>> {
  return run(async () => {
    await guardOwner();
    if (!(await firstBoard())) return { ok: false, error: "Name your product first." };
    await updateInstance({ setupCompletedAt: new Date(), setupTokenHash: null });
    (await cookies()).delete(SETUP_COOKIE);
    updateTag("boards");
    return { ok: true, adminUrl: "/admin", publicUrl: "/" };
  });
}
