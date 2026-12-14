"use server";

import { cookies, headers } from "next/headers";
import { after } from "next/server";
import { updateTag } from "next/cache";
import { and, count, eq, gt, inArray, isNull, notInArray, or, sql } from "drizzle-orm";
import * as z from "zod";
import { db, schema } from "@/db";
import { settingsWithDefaults, type BoardSettings } from "@/db/schema";
import { INVITE_DAYS, normalizeWebsite, type Work } from "@/components/admin/settings/model";
import { publicHost } from "@/lib/board-switch";
import { DELETED_COOKIE, DELETED_PATH, DELETED_SECONDS, encodeDeleted } from "@/lib/deleted-board";
import { action, AdminError, boardSettings, forBoard, publicUrl, refresh, type ActionResult, type AdminScope } from "@/lib/server/admin";
import { inviteUrl, newInviteToken, savedWork } from "@/lib/server/admin-settings";
import type { KeyScope } from "@/lib/server/agent-keys";
import { createKey, revokeKey, type AgentKeyRow } from "@/lib/server/agents";
import { getAuth } from "@/lib/server/auth";
import { BillingError, billingOn, checkoutUrl, closeAfterDelete, endBilling, listInvoices, lockBilling, portalUrl, type InvoiceRow } from "@/lib/server/billing";
import { addDomain, checkDomainNow, detach as detachDomain, DomainError, releaseDomains, removeDomain, type DomainView } from "@/lib/server/domains";
import { inviteEmail, testEmail } from "@/lib/server/emails";
import { appUrl, authSecret, emailConfig, extras, mode, saveEmail, saveExtras, updateInstance, type Smtp } from "@/lib/server/instance";
import { LIMITS } from "@/lib/server/limits";
import { sendMail, testSmtp, type SmtpFailure } from "@/lib/server/mail";
import { allow } from "@/lib/server/rate-limit";
import { seatProblem } from "@/lib/server/seats";
import { sha256 } from "@/lib/server/secrets";
import { openUndo, sealUndo } from "@/lib/server/undo-token";
import { SETUP_COOKIE } from "@/lib/server/setup-token";
import { newToken, normalizeToken, setupBanner } from "@/lib/setup-token-format";
import { siteInfo, type SiteInfo } from "@/lib/server/site-info";
import { saveImage } from "@/lib/server/uploads";

/**
 * Server actions behind Settings (prototypes/34). Everything in the Save bar goes through `saveSettings` in one
 * transaction; team changes, uploads, tests and deleting the board happen at once. Every action checks the role
 * with `forBoard`, validates with zod, scopes every query to the board and refreshes its public page.
 */

const TONES = ["gray", "violet", "blue", "cyan", "green", "amber", "orange", "pink"] as const;

const generalInput = z.object({
  name: z.string().trim().min(1, "Add your product’s name.").max(60, "Keep the name under 60 characters."),
  tagline: z.string().trim().max(140, "Keep the tagline under 140 characters."),
  website: z.string().trim().max(300),
  logoUrl: z
    .string()
    .regex(/^\/uploads\/[0-9a-f-]{36}\.\w+$/)
    .nullable(),
  color: z.string().regex(/^#[0-9a-f]{6}$/i, "Pick a colour."),
  badge: z.boolean(),
  sections: z
    .object({ roadmap: z.boolean(), requests: z.boolean(), changelog: z.boolean() })
    .refine((s) => s.roadmap || s.requests || s.changelog, "Keep at least one part of your page on."),
});

const statusesInput = z
  .array(
    z.object({
      id: z.uuid(),
      label: z.string().trim().min(1, "Every status needs a name.").max(24, "Keep status names under 24 characters."),
      description: z.string().trim().max(80, "Keep the line under a status under 80 characters."),
      color: z.enum(TONES),
      hidden: z.boolean(),
    }),
  )
  .max(8);

const displayInput = z.object({ showBugs: z.boolean(), showVotes: z.boolean(), showFilterCounts: z.boolean() });

const areasInput = z.object({
  show: z.boolean(),
  list: z
    .array(z.object({ id: z.string().max(60), name: z.string().trim().min(1, "An area needs a name.").max(24, "Keep area names under 24 characters.") }))
    .max(100, "That’s a lot of areas. Keep it under 100.")
    .refine((l) => new Set(l.map((a) => a.name.toLowerCase())).size === l.length, "Two areas have the same name."),
});

const requestsInput = z.object({
  whoCanPost: z.enum(["verified", "approve"]),
  suggestDuplicates: z.boolean(),
  duplicateMethod: z.enum(["keywords", "gemini"]),
  declineTemplates: z
    .array(
      z.object({
        name: z.string().trim().min(1, "Give every decline reason a name.").max(40, "Keep template names under 40 characters."),
        body: z.string().trim().min(1, "Every decline reason needs a message.").max(1000, "Keep decline messages under 1,000 characters."),
      }),
    )
    .max(20),
  // Optional, so a tab opened before this setting existed still saves; left out, the saved value stays.
  notifyTeam: z.boolean().optional(),
});

const changelogInput = z.object({
  digest: z.enum(["instant", "weekly"]),
  emailFooter: z.enum(["minimal", "links"]),
  defaultArt: z.enum(["shapes", "status", "version", "none"]),
});

const GEMINI_KEY = /^AIza[0-9A-Za-z_-]{20,}$/;

const aiInput = z.object({
  on: z.boolean(),
  dup: z.boolean(),
  draft: z.boolean(),
  summary: z.boolean(),
  key: z
    .string()
    .trim()
    .refine((k) => !k || GEMINI_KEY.test(k), "Gemini keys start with AIza."),
  removeKey: z.boolean(),
});

const smtpInput = z.object({
  host: z.string().trim().min(1, "Add the SMTP server.").max(253),
  port: z.coerce.number().int().min(1, "Use a port between 1 and 65535.").max(65535, "Use a port between 1 and 65535."),
  security: z.enum(["starttls", "tls", "none"]),
  user: z.string().trim().max(254),
  password: z.string().max(1024),
  from: z.string().trim().min(3, "Add the address emails come from.").max(254),
});

/* ---------- the Save bar ---------- */

/** Saves what changed in the working copy. Returns the fresh saved copy (new areas get their ids). */
export async function saveSettings(boardId: string, patch: Partial<Work>): Promise<ActionResult<{ saved: Work }>> {
  return action(async () => {
    const { board } = await forBoard("admin", boardId);
    const general = patch.general && generalInput.parse(patch.general);
    const statuses = patch.statuses && statusesInput.parse(patch.statuses);
    const display = patch.display && displayInput.parse(patch.display);
    const areas = patch.areas && areasInput.parse(patch.areas);
    const requests = patch.requests && requestsInput.parse(patch.requests);
    const changelog = patch.changelog && changelogInput.parse(patch.changelog);
    const ai = patch.ai && aiInput.parse(patch.ai);
    const smtp = patch.smtp && smtpInput.parse(patch.smtp);

    let website: string | null = null;
    if (general?.website) {
      website = normalizeWebsite(general.website);
      if (!z.url({ protocol: /^https?$/ }).safeParse(website).success) throw new AdminError("That website doesn’t look right. Try harbor.app or https://harbor.app.");
    }

    // Gemini can only find duplicates with a key: one in the environment, one saved, or the one being saved now.
    const settingsNow = boardSettings(board);
    const method = requests?.duplicateMethod ?? settingsNow.requests.duplicateMethod;
    if (method === "gemini" && (patch.requests || patch.ai)) {
      const ex = await extras();
      const keyAfter = ai?.removeKey ? ex.gemini?.source === "env" : !!(ex.gemini || ai?.key);
      if (!keyAfter) throw new AdminError("Gemini needs an API key. Add one under AI, or use keyword match.");
    }
    if ((smtp || ai?.key || ai?.removeKey) && mode() !== "self") throw new AdminError("Email and AI keys are managed by Ductmap Cloud.");
    if (smtp && (await emailConfig()).source === "env") throw new AdminError("Email is set in the environment (SMTP_URL), so change it in .env.");

    await db.transaction(async (tx) => {
      const current = settingsWithDefaults(board.settings as Partial<BoardSettings>) as BoardSettings & { badge?: boolean; ai?: object };
      const next: BoardSettings & { badge?: boolean; ai?: object } = { ...current };
      if (general) {
        next.sections = general.sections;
        next.badge = general.badge;
      }
      if (display) Object.assign(next, display);
      if (areas) next.showAreas = areas.show;
      if (requests) next.requests = { ...requests, notifyTeam: requests.notifyTeam ?? current.requests.notifyTeam };
      if (changelog) {
        next.emailFooter = changelog.emailFooter;
        next.changelog = { digest: changelog.digest, defaultArt: changelog.defaultArt };
      }
      if (ai) next.ai = { on: ai.on, dup: ai.dup, draft: ai.draft, summary: ai.summary };

      await tx
        .update(schema.boards)
        .set({
          settings: next,
          ...(general && {
            name: general.name,
            tagline: general.tagline || null,
            websiteUrl: website,
            logoUrl: general.logoUrl,
            brandColor: general.color.toLowerCase(),
          }),
        })
        .where(eq(schema.boards.id, board.id));

      if (statuses) {
        const ids = (await tx.select({ id: schema.statuses.id }).from(schema.statuses).where(eq(schema.statuses.boardId, board.id))).map((s) => s.id);
        if (statuses.length !== ids.length || statuses.some((s) => !ids.includes(s.id))) throw new AdminError("The statuses changed somewhere else. Reload and try again.");
        for (const s of statuses) {
          await tx
            .update(schema.statuses)
            .set({ label: s.label, description: s.description || null, color: s.color, hidden: s.hidden })
            .where(and(eq(schema.statuses.id, s.id), eq(schema.statuses.boardId, board.id)));
        }
      }

      if (areas) await saveAreas(tx, board.id, areas.list);
    });

    if (ai && (ai.key || ai.removeKey)) await saveExtras({ geminiKey: ai.key ? ai.key : null });
    if (smtp) {
      const stored = (await emailConfig()).smtp;
      const password = smtp.password || (stored && stored.host === smtp.host && stored.user === smtp.user ? stored.password : "");
      await saveEmail({ provider: stored?.provider ?? "other", ...smtp, password });
    }

    refresh(board.id);
    updateTag("boards");
    const fresh = await db.query.boards.findFirst({ where: eq(schema.boards.id, board.id) });
    return { ok: true, saved: await savedWork(fresh!) };
  });
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Areas: the list is the new order. Saved ones keep their id (renamed, moved); ones missing from the list are deleted
 * (their items keep working, with no area); `new:` ones are created. Names are unique per board in any case, so kept
 * areas take a temporary name first and swaps like A↔B can't collide.
 */
async function saveAreas(tx: Tx, boardId: string, list: { id: string; name: string }[]) {
  const existing = await tx.select({ id: schema.areas.id }).from(schema.areas).where(eq(schema.areas.boardId, boardId));
  const ids = new Set(existing.map((a) => a.id));
  const kept = list.filter((a) => ids.has(a.id)).map((a) => a.id);
  for (const a of list) if (!a.id.startsWith("new:") && !ids.has(a.id)) throw new AdminError("An area changed somewhere else. Reload and try again.");

  await tx
    .delete(schema.areas)
    .where(kept.length ? and(eq(schema.areas.boardId, boardId), notInArray(schema.areas.id, kept)) : eq(schema.areas.boardId, boardId));
  if (kept.length) {
    await tx
      .update(schema.areas)
      .set({ name: sql`'~' || ${schema.areas.id}::text` })
      .where(and(eq(schema.areas.boardId, boardId), inArray(schema.areas.id, kept)));
  }
  for (const [position, a] of list.entries()) {
    if (ids.has(a.id)) await tx.update(schema.areas).set({ name: a.name, position }).where(and(eq(schema.areas.id, a.id), eq(schema.areas.boardId, boardId)));
    else await tx.insert(schema.areas).values({ boardId, name: a.name, position });
  }
}

/* ---------- General: logo and "fill from website" (the upload happens now; using it waits for Save) ---------- */

export async function uploadLogo(boardId: string, form: FormData): Promise<ActionResult<{ url: string }>> {
  return action<{ url: string }>(async () => {
    await forBoard("admin", boardId);
    const file = form.get("file");
    if (!(file instanceof File)) return { ok: false, error: "Choose an image.", field: "logo" };
    try {
      return { ok: true, url: await saveImage(new Uint8Array(await file.arrayBuffer())) };
    } catch (error) {
      return { ok: false, error: (error as Error).message, field: "logo" };
    }
  });
}

export async function lookupWebsite(boardId: string, url: string): Promise<ActionResult<{ info: SiteInfo }>> {
  return action<{ info: SiteInfo }>(async () => {
    await forBoard("admin", boardId);
    try {
      return { ok: true, info: await siteInfo(normalizeWebsite(url)) };
    } catch (error) {
      const reason = error instanceof Error && error.name !== "TimeoutError" ? error.message : "The site took too long to answer.";
      return { ok: false, error: `Couldn’t read that site. ${reason}`, field: "website" };
    }
  });
}

/* ---------- AI and Email tests (nothing is saved) ---------- */

export async function testGeminiKey(boardId: string, key: string): Promise<ActionResult> {
  return action<object>(async () => {
    await forBoard("admin", boardId);
    const k = key.trim() || (await extras()).gemini?.key || "";
    if (!GEMINI_KEY.test(k)) return { ok: false, error: "Gemini keys start with AIza.", field: "geminiKey" };
    const res = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", {
      headers: { "x-goog-api-key": k },
      signal: AbortSignal.timeout(8000),
    }).catch(() => null);
    if (!res) return { ok: false, error: "Couldn’t reach Google from this server.", field: "geminiKey" };
    if (!res.ok) return { ok: false, error: "Google didn’t accept that key.", field: "geminiKey" };
    return { ok: true };
  });
}

/** Sends a real test email with the form's SMTP settings (before they're saved) to the signed-in person. */
export async function sendTestEmail(boardId: string, input: Work["smtp"]): Promise<ActionResult<{ to: string; sent: boolean; kind?: SmtpFailure; reply?: string }>> {
  return action<{ to: string; sent: boolean; kind?: SmtpFailure; reply?: string }>(async () => {
    const { user, board } = await forBoard("admin", boardId);
    if (mode() !== "self") throw new AdminError("Email is managed by Ductmap Cloud.");
    const mail = await emailConfig();
    let smtp: Smtp;
    if (mail.source === "env" || !input) {
      if (!mail.smtp) throw new AdminError("There’s no email server to test yet.");
      smtp = mail.smtp;
    } else {
      const v = smtpInput.parse(input);
      const stored = mail.smtp;
      const password = v.password || (stored && stored.host === v.host && stored.user === v.user ? stored.password : "");
      smtp = { provider: stored?.provider ?? "other", ...v, password };
    }
    const result = await testSmtp(smtp, user.email, testEmail({ instance: board.name }));
    return result.ok ? { ok: true, to: user.email, sent: true } : { ok: true, to: user.email, sent: false, kind: result.kind, reply: result.reply };
  });
}

/* ---------- Team ---------- */

const roleInput = z.enum(["admin", "editor"]);
const emailsInput = z.array(z.email("One of those doesn’t look like an email address.").max(254)).min(1, "Add an email first.").max(20, "Invite up to 20 people at a time.");

/** Invites go out right away (they don't wait for Save). Re-inviting someone sends them a fresh link. */
export async function invite(boardId: string, input: { emails: string[]; role: "admin" | "editor" }): Promise<ActionResult<{ sent: string[]; logged: boolean }>> {
  return action(async () => {
    const scope = await forBoard("admin", boardId);
    const role = roleInput.parse(input.role);
    const emails = [...new Set(emailsInput.parse(input.emails.map((e) => e.trim().toLowerCase())))];
    const onTeam = await db
      .select({ email: schema.users.email })
      .from(schema.members)
      .innerJoin(schema.users, eq(schema.users.id, schema.members.userId))
      .where(and(eq(schema.members.boardId, scope.board.id), inArray(sql`lower(${schema.users.email})`, emails)));
    if (onTeam.length) throw new AdminError(`${onTeam.map((m) => m.email).join(", ")} ${onTeam.length === 1 ? "is" : "are"} already on the team.`);
    if (seatsCapped(scope.board)) {
      const problem = await seatProblem(scope.board.id, { emails });
      if (problem) throw new AdminError(problem);
    }
    await inviteLimit(scope, emails);

    let logged = false;
    for (const email of emails) logged = (await sendInvite(scope, email, role)) || logged;
    refresh(scope.board.id);
    return { ok: true, sent: emails, logged };
  });
}

/**
 * Invites email people who never asked for it, so in the cloud they're limited (limits.ts): per person and per address
 * an hour, per board a day. A suspended board sends none. Self-hosted teams invite as they like.
 */
async function inviteLimit(scope: AdminScope, emails: string[]) {
  if (scope.board.suspendedAt) throw new AdminError("This board is suspended, so it can’t send invites.");
  if (mode() !== "cloud") return;
  const TOO_MANY = "That’s a lot of invites for now. Try again later.";
  for (const email of emails) {
    if (!allow(`invite-address:${scope.board.id}:${email}`, LIMITS.invitesPerAddress)) throw new AdminError(`${email} got a few invites already. Try again later.`);
  }
  for (let i = 0; i < emails.length; i++) if (!allow(`invite:${scope.user.id}`, LIMITS.invitesPerPerson)) throw new AdminError(TOO_MANY);
  // Each send is logged in invite_sends, which only grows: a resend or a revoke can't bring the day's count down.
  // Locked per board, so invites sent at the same moment can't all read the same count.
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`invites:${scope.board.id}`}))`);
    const [sent] = await tx
      .select({ n: count() })
      .from(schema.inviteSends)
      .where(and(eq(schema.inviteSends.boardId, scope.board.id), gt(schema.inviteSends.createdAt, new Date(Date.now() - 86_400_000))));
    if ((sent?.n ?? 0) + emails.length > LIMITS.invitesPerBoardDay) throw new AdminError(TOO_MANY);
    await tx.insert(schema.inviteSends).values(emails.map(() => ({ boardId: scope.board.id })));
  });
}

/** Free's seat limit applies once Pro can be bought; until then every cloud board is on Free in the beta. */
const seatsCapped = (board: { plan: string }) => board.plan === "free" && billingOn();

/** Creates or renews the open invite for `email` and emails the link. True when it went to the server log. */
async function sendInvite(scope: Awaited<ReturnType<typeof forBoard>>, email: string, role: "admin" | "editor" | "owner") {
  const { token, hash } = newInviteToken();
  const expiresAt = new Date(Date.now() + INVITE_DAYS * 86_400_000);
  const [open] = await db
    .select({ id: schema.invites.id })
    .from(schema.invites)
    .where(and(eq(schema.invites.boardId, scope.board.id), isNull(schema.invites.acceptedAt), sql`lower(${schema.invites.email}) = ${email}`));
  if (open) {
    await db
      .update(schema.invites)
      .set({ role, tokenHash: hash, expiresAt, invitedById: scope.user.id, createdAt: new Date() })
      .where(eq(schema.invites.id, open.id));
  } else {
    await db.insert(schema.invites).values({ boardId: scope.board.id, email, role, tokenHash: hash, expiresAt, invitedById: scope.user.id });
  }
  const sent = await sendMail({ to: email, ...inviteEmail({ board: scope.board.name, from: scope.user.name, role, url: inviteUrl(token), days: INVITE_DAYS }) });
  return sent.delivered === "log";
}

export async function resendInvite(boardId: string, id: string): Promise<ActionResult<{ email: string; logged: boolean }>> {
  return action(async () => {
    const scope = await forBoard("admin", boardId);
    const row = await openInvite(scope.board.id, id);
    await inviteLimit(scope, [row.email.toLowerCase()]);
    const logged = await sendInvite(scope, row.email.toLowerCase(), row.role);
    refresh(scope.board.id);
    return { ok: true, email: row.email, logged };
  });
}

/**
 * Cancels an invite: its link stops working. Returns what Undo needs to bring the same link back, sealed (see
 * undo-token.ts): the browser never sees the token hash, and can't make up an invite for an address of its choosing,
 * which would sign it in as that account.
 */
export async function revokeInvite(boardId: string, id: string): Promise<ActionResult<{ undo: string }>> {
  return action(async () => {
    const scope = await forBoard("admin", boardId);
    const row = await openInvite(scope.board.id, id);
    await db.delete(schema.invites).where(and(eq(schema.invites.id, row.id), eq(schema.invites.boardId, scope.board.id)));
    refresh(scope.board.id);
    const revoked = { id: row.id, email: row.email, role: row.role, tokenHash: row.tokenHash, expiresAt: row.expiresAt.toISOString(), createdAt: row.createdAt.toISOString(), invitedById: row.invitedById };
    return { ok: true, undo: sealUndo("invite", scope.board.id, revoked, (await authSecret()).value) };
  });
}

const UNDO_GONE = "It’s too late to undo that. Send a new invite instead.";

const revokedInput = z.object({
  id: z.uuid(),
  email: z.email(),
  role: z.enum(["admin", "editor"]),
  tokenHash: z.string().regex(/^[0-9a-f]{64}$/),
  expiresAt: z.iso.datetime(),
  createdAt: z.iso.datetime(),
  invitedById: z.uuid().nullable(),
});

/** Undo for revokeInvite: the same invite, so the link already emailed works again. */
export async function restoreInvite(boardId: string, undo: string): Promise<ActionResult> {
  return action(async () => {
    const scope = await forBoard("admin", boardId);
    if (scope.board.suspendedAt) throw new AdminError("This board is suspended, so it can’t send invites.");
    const sealed = openUndo(undo, "invite", scope.board.id, (await authSecret()).value);
    if (!sealed) throw new AdminError(UNDO_GONE);
    const v = revokedInput.parse(sealed.data);
    await db.transaction(async (tx) => {
      if (!(await claimUndo(tx, scope, sealed.nonce, "invite"))) throw new AdminError("That was undone already.");
      // Only the invite that was cancelled comes back: not one that's back already, or was replaced by a newer one.
      const [newer] = await tx
        .select({ id: schema.invites.id })
        .from(schema.invites)
        .where(
          or(
            eq(schema.invites.id, v.id),
            eq(schema.invites.tokenHash, v.tokenHash),
            and(eq(schema.invites.boardId, scope.board.id), isNull(schema.invites.acceptedAt), sql`lower(${schema.invites.email}) = ${v.email.toLowerCase()}`),
          ),
        )
        .limit(1);
      if (newer) throw new AdminError(`There’s a newer invite for ${v.email} already.`);
      if (seatsCapped(scope.board)) {
        const problem = await seatProblem(scope.board.id, { extra: 1 }, tx);
        if (problem) throw new AdminError(problem);
      }
      await tx.insert(schema.invites).values({
        id: v.id,
        boardId: scope.board.id,
        email: v.email,
        role: v.role,
        tokenHash: v.tokenHash,
        expiresAt: new Date(v.expiresAt),
        createdAt: new Date(v.createdAt),
        invitedById: v.invitedById,
      });
    });
    refresh(scope.board.id);
    return { ok: true };
  });
}

/**
 * Makes an Undo token work once: records its nonce as an activity line on the board, in the caller's transaction.
 * False when the nonce was used already. Claims of the same nonce wait for each other (a transaction lock).
 */
async function claimUndo(tx: Tx, scope: AdminScope, nonce: string, kind: "invite" | "member"): Promise<boolean> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`ductmap:undo:${nonce}`}))`);
  const [used] = await tx
    .select({ id: schema.activity.id })
    .from(schema.activity)
    .where(and(eq(schema.activity.boardId, scope.board.id), eq(schema.activity.kind, "undo.used"), sql`${schema.activity.data}->>'nonce' = ${nonce}`))
    .limit(1);
  if (used) return false;
  await tx.insert(schema.activity).values({ boardId: scope.board.id, actorId: scope.user.id, kind: "undo.used", data: { nonce, undo: kind } });
  return true;
}

async function openInvite(boardId: string, id: string) {
  const inviteId = z.uuid().parse(id);
  const row = await db.query.invites.findFirst({
    where: and(eq(schema.invites.id, inviteId), eq(schema.invites.boardId, boardId), isNull(schema.invites.acceptedAt)),
  });
  if (!row) throw new AdminError("That invite isn’t open any more.");
  return row;
}

async function memberOf(boardId: string, userId: string) {
  const id = z.uuid().parse(userId);
  const row = await db.query.members.findFirst({ where: and(eq(schema.members.boardId, boardId), eq(schema.members.userId, id)) });
  if (!row) throw new AdminError("They aren’t on the team any more.");
  return row;
}

/** Admin ↔ Editor. The owner's role changes only by handing ownership over. */
export async function changeRole(boardId: string, userId: string, role: "admin" | "editor"): Promise<ActionResult<{ was: "admin" | "editor" }>> {
  return action(async () => {
    const scope = await forBoard("admin", boardId);
    const next = roleInput.parse(role);
    const m = await memberOf(scope.board.id, userId);
    if (m.role === "owner") throw new AdminError("The owner stays the owner until they hand it over.");
    if (m.userId === scope.user.id) throw new AdminError("You can’t change your own role. Ask the owner.");
    await db
      .update(schema.members)
      .set({ role: next })
      .where(and(eq(schema.members.boardId, scope.board.id), eq(schema.members.userId, m.userId)));
    refresh(scope.board.id);
    return { ok: true, was: m.role };
  });
}

/** The owner hands the board to a teammate and becomes an admin. There's always exactly one owner. */
export async function transferOwnership(boardId: string, userId: string): Promise<ActionResult> {
  return action(async () => {
    const scope = await forBoard("owner", boardId);
    const m = await memberOf(scope.board.id, userId);
    if (m.userId === scope.user.id) throw new AdminError("You’re the owner already.");
    await db.transaction(async (tx) => {
      await tx
        .update(schema.members)
        .set({ role: "admin" })
        .where(and(eq(schema.members.boardId, scope.board.id), eq(schema.members.userId, scope.user.id)));
      await tx
        .update(schema.members)
        .set({ role: "owner" })
        .where(and(eq(schema.members.boardId, scope.board.id), eq(schema.members.userId, m.userId)));
    });
    refresh(scope.board.id);
    return { ok: true };
  });
}

/** Takes someone off the team. Their account stays, so Undo puts them back with the same role. */
export async function removeMember(boardId: string, userId: string): Promise<ActionResult<{ role: "admin" | "editor"; undo: string }>> {
  return action(async () => {
    const scope = await forBoard("admin", boardId);
    const m = await memberOf(scope.board.id, userId);
    if (m.role === "owner") throw new AdminError("The owner can’t be removed. Hand ownership over first.");
    if (m.userId === scope.user.id) throw new AdminError("You can’t remove yourself. Ask another admin or the owner.");
    await db.delete(schema.members).where(and(eq(schema.members.boardId, scope.board.id), eq(schema.members.userId, m.userId)));
    // Their API keys for this board are revoked for good: bringing the person back (or Undo) doesn't revive them.
    await db
      .update(schema.apiKeys)
      .set({ revokedAt: new Date() })
      .where(and(eq(schema.apiKeys.boardId, scope.board.id), eq(schema.apiKeys.createdById, m.userId), isNull(schema.apiKeys.revokedAt)));
    refresh(scope.board.id);
    const undo = sealUndo("member", scope.board.id, { userId: m.userId, role: m.role }, (await authSecret()).value);
    return { ok: true, role: m.role, undo };
  });
}

/** Undo for removeMember. Sealed, so it only puts back someone who was just removed from this board. */
export async function restoreMember(boardId: string, undo: string): Promise<ActionResult> {
  return action(async () => {
    const scope = await forBoard("admin", boardId);
    const sealed = openUndo<{ userId: string; role: string }>(undo, "member", scope.board.id, (await authSecret()).value);
    if (!sealed) throw new AdminError("It’s too late to undo that. Invite them again instead.");
    const id = z.uuid().parse(sealed.data.userId);
    const r = roleInput.parse(sealed.data.role);
    await db.transaction(async (tx) => {
      if (!(await claimUndo(tx, scope, sealed.nonce, "member"))) throw new AdminError("That was undone already.");
      const user = await tx.query.users.findFirst({ where: eq(schema.users.id, id) });
      if (!user) throw new AdminError("That account is gone, so invite them again.");
      const back = await tx.query.members.findFirst({ where: and(eq(schema.members.boardId, scope.board.id), eq(schema.members.userId, id)) });
      if (back) throw new AdminError("They’re on the team already.");
      if (seatsCapped(scope.board)) {
        const problem = await seatProblem(scope.board.id, { extra: 1 }, tx);
        if (problem) throw new AdminError(problem);
      }
      await tx.insert(schema.members).values({ boardId: scope.board.id, userId: id, role: r });
    });
    refresh(scope.board.id);
    return { ok: true };
  });
}

/* ---------- Data: delete the board ---------- */

/**
 * Deletes the board and everything on it (owner only, typed confirmation). On a self-hosted instance the board is
 * the whole point, so the instance goes back to first-run setup, as safely as it started:
 * - everyone left without a board loses their account (and every session), so nobody stays signed in and the setup
 *   wizard can create a fresh owner;
 * - setup is marked unfinished and a new one-time setup token goes to the server log, so only someone who can read
 *   the log can claim the instance again (exactly like a fresh `docker compose up`);
 * - instance settings (email server, sign-in providers, AI key) stay, so the wizard starts with them filled in.
 * The proxy notices a self-hosted instance without a board and sends visitors to /setup.
 *
 * In the cloud an account outlives its boards, so the owner stays signed in: they may be on other boards, and with
 * none left /start makes a new one straight away. They go to /deleted, which says what happened; a short-lived cookie
 * carries the board's name, address, custom domain and whether a subscription was stopped (lib/deleted-board.ts).
 */
export async function deleteBoard(boardId: string, confirm: string): Promise<ActionResult<{ next: string }>> {
  return action(async () => {
    const { board } = await forBoard("owner", boardId);
    if (confirm.trim().toLowerCase() !== board.slug.toLowerCase()) throw new AdminError(`Type ${board.slug} to confirm.`);
    const self = mode() === "self";
    let token: string | null = null;
    let closing: string[] = [];
    let domain: string | null = null;
    await db.transaction(async (tx) => {
      // Cloud: the board's billing is locked first, and its subscriptions are written down to close inside the
      // transaction, after the delete, so a failure rolls it all back. They're closed once it commits (see endBilling).
      const billing = self ? null : await billingStep(() => lockBilling(tx, board.id));
      // Its custom domain, if any, is let go with it: off Vercel right after (below), or by the jobs.
      if (!self) domain = (await detachDomain(board.id, tx))?.host ?? null;
      await tx.delete(schema.boards).where(eq(schema.boards.id, board.id));
      if (!self) closing = await billingStep(() => endBilling(tx, board.id, billing));
      if (self) {
        // Teammates with no other board: their accounts go too (sessions and linked sign-ins cascade).
        await tx.delete(schema.users).where(sql`not exists (select 1 from ${schema.members} where ${schema.members.userId} = ${schema.users.id})`);
        await tx.delete(schema.verifications);
      }
    });
    // After the answer is sent; the sweep closes whatever this doesn't.
    if (closing.length) after(() => closeAfterDelete(closing));
    if (!self) after(() => releaseDomains().catch(() => 0));
    updateTag("boards");
    refresh(board.id);
    if (!self) {
      const host = publicHost(publicUrl({ slug: board.slug }), appUrl());
      const flash = encodeDeleted({ name: board.name, host, domain, pro: closing.length > 0 });
      if (!flash) return { ok: true, next: "/admin" };
      (await cookies()).set(DELETED_COOKIE, flash, {
        httpOnly: true,
        sameSite: "lax",
        secure: appUrl().startsWith("https://"),
        path: DELETED_PATH,
        maxAge: DELETED_SECONDS,
      });
      return { ok: true, next: DELETED_PATH };
    }
    if (!(await db.query.boards.findFirst())) {
      token = newToken();
      await updateInstance({ setupCompletedAt: null, setupTokenHash: sha256(normalizeToken(token)) });
      (await cookies()).delete(SETUP_COOKIE);
      console.log(`[ductmap] The board "${board.name}" was deleted, so this instance is back to first-run setup.`);
      console.log(setupBanner(token, appUrl()));
    }
    // Self-hosted: sign this browser out too (the session row is gone already when the owner has no other board).
    try {
      await (await getAuth()).api.signOut({ headers: await headers() });
    } catch {}
    return { ok: true, next: token ? "/setup" : "/admin" };
  });
}

/* ---------- Custom domain (cloud) ---------- */

/** Domain errors are sentences for the page; anything else (Vercel down) is logged and gets a general one. */
async function domainStep(fn: () => Promise<DomainView>): Promise<ActionResult<{ domain: DomainView }>> {
  try {
    return { ok: true, domain: await fn() };
  } catch (error) {
    if (error instanceof DomainError) throw new AdminError(error.message);
    console.error("[ductmap] Custom domain request failed:", error instanceof Error ? error.message : error);
    throw new AdminError("Vercel didn’t answer. Try again in a minute.");
  }
}

/** Adds a custom domain and checks it once. Owners and admins of a Pro board; at most 10 tries an hour per board, 20 per person. */
export async function addCustomDomain(boardId: string, input: unknown): Promise<ActionResult<{ domain: DomainView }>> {
  return action(async () => {
    const { board, user } = await forBoard("admin", boardId);
    const typed = z.string().max(300).parse(input);
    const r = await domainStep(() => addDomain(board, typed, new Date(), user.id));
    if (r.ok) console.log(`[ductmap] ${user.email} added the domain ${r.domain.custom?.host} to ${board.slug}.`);
    return r;
  });
}

/** Checks the board's custom domain with Vercel now (Settings also polls this while the domain isn't live). */
export async function checkCustomDomain(boardId: string): Promise<ActionResult<{ domain: DomainView }>> {
  return action(async () => {
    const { board } = await forBoard("admin", boardId);
    return domainStep(() => checkDomainNow(board));
  });
}

/** Disconnects the custom domain: the board is back on its free link at once. Owners and admins. */
export async function removeCustomDomain(boardId: string): Promise<ActionResult<{ domain: DomainView }>> {
  return action(async () => {
    const { board, user } = await forBoard("admin", boardId);
    const r = await domainStep(() => removeDomain(board));
    console.log(`[ductmap] ${user.email} removed the custom domain from ${board.slug}.`);
    return r;
  });
}

/* ---------- AI agents: API keys ---------- */

/** A new API key for an AI agent. Owners and admins. The key comes back once, here, and is never shown again. */
export async function createAgentKey(boardId: string, input: { name: string; scope: KeyScope }): Promise<ActionResult<{ key: string; row: AgentKeyRow }>> {
  return action(async () => {
    const scope = await forBoard("admin", boardId);
    const made = await createKey(scope, input);
    console.log(`[ductmap] ${scope.user.email} created the API key ${made.row.prefix}… (“${made.row.name}”, ${made.row.scope}) on ${scope.board.slug}.`);
    return { ok: true, ...made };
  });
}

/** Revokes a key: the agent using it is refused from its next request. Owners and admins. */
export async function revokeAgentKey(boardId: string, id: string): Promise<ActionResult<{ name: string }>> {
  return action(async () => {
    const scope = await forBoard("admin", boardId);
    const name = await revokeKey(scope.board.id, id);
    if (!name) throw new AdminError("That key is already revoked. Reload the page.");
    return { ok: true, name };
  });
}

/* ---------- Plan & billing (cloud) ---------- */

/** Billing's own errors are sentences for the page; Stripe's are logged and get a general one. */
async function billingStep<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof BillingError) throw new AdminError(error.message);
    console.error("[ductmap] Stripe request failed:", error instanceof Error ? error.message : error);
    throw new AdminError("Stripe didn’t answer. Try again in a minute.");
  }
}

/**
 * Stripe Checkout for Pro, monthly or yearly. Owner only. `firstPaymentOn` is the date the page showed (or null), so
 * the checkout charges when the page said it would. The page sends the browser to the returned address.
 */
export async function startCheckout(boardId: string, period: unknown, firstPaymentOn: unknown): Promise<ActionResult<{ url: string }>> {
  return action(async () => {
    const { board, user } = await forBoard("owner", boardId);
    if (!billingOn()) throw new AdminError("Billing isn’t set up on this instance.");
    const p = z.enum(["monthly", "yearly"]).parse(period);
    const first = z.string().max(40).nullable().parse(firstPaymentOn ?? null);
    return { ok: true, url: await billingStep(() => checkoutUrl(board, user.email, p, first)) };
  });
}

/** The board's last invoices from Stripe, loaded after Settings renders. Owner only. */
export async function loadInvoices(boardId: string): Promise<ActionResult<{ invoices: InvoiceRow[] }>> {
  return action(async () => {
    const { board } = await forBoard("owner", boardId);
    if (!billingOn()) return { ok: true, invoices: [] };
    try {
      return { ok: true, invoices: await listInvoices(board.id) };
    } catch (error) {
      console.error("[ductmap] Listing invoices failed:", error instanceof Error ? error.message : error);
      throw new AdminError("Invoices couldn’t load. Try again in a minute.");
    }
  });
}

/** Stripe's customer portal: the card, invoices and cancelling. Owner only. */
export async function openBillingPortal(boardId: string): Promise<ActionResult<{ url: string }>> {
  return action(async () => {
    const { board } = await forBoard("owner", boardId);
    if (!billingOn()) throw new AdminError("Billing isn’t set up on this instance.");
    return { ok: true, url: await billingStep(() => portalUrl(board.id)) };
  });
}
