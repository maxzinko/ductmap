"use server";

/**
 * What visitors can do on a public board: vote, post a request, subscribe to the changelog, and manage their email
 * preferences (prototypes/38-auth.html: #vote-confirm, #preferences, #unsubscribed).
 *
 * The board comes from the request's host, like the public page itself. A visitor confirmed in this browser
 * (a signed cookie) acts at once; anyone else gets `{ ok: false, needEmail: true as const }`, and the page asks for an email
 * (bottom sheet on phones, popover on desktop), calls `requestCode` with the action, then `confirmWithCode`.
 * The emailed link does the same through /v/confirm.
 */

import { after } from "next/server";
import { cookies, headers } from "next/headers";
import { revalidateTag } from "next/cache";
import * as z from "zod";
import { settingsWithDefaults, type VisitorAction } from "@/db/schema";
import { boardForHost } from "@/lib/board";
import { getRequests, getRoadmap } from "@/lib/public-data";
import { matcher, rank, SUGGEST_SCORE } from "@/lib/similar";
import { confirmEmail } from "@/lib/emails/visitor";
import { db, schema } from "@/db";
import { and, eq } from "drizzle-orm";
import { REQUEST_STATUS, type RequestStatus, type StatusKind, type Tone } from "@/lib/view";
import { appUrl, mode } from "@/lib/server/instance";
import { sendMail } from "@/lib/server/mail";
import { nameProblem } from "@/lib/format";
import { LIMITS, type Window } from "@/lib/server/limits";
import { allow, clientIp } from "@/lib/server/rate-limit";
import { boardOrigin, mailBoard } from "@/lib/server/notify";
import {
  CODE_MINUTES,
  confirmCode,
  deleteVisitor,
  postRequest as createRequest,
  preferences as readPreferences,
  prefToken,
  savePreferences,
  setVisitorName,
  setVote,
  startConfirmation,
  subscribe as subscribeVisitor,
  unsubscribeAll,
  VISITOR_COOKIE,
  visitorCookie,
  VisitorError,
  visitorFromCookie,
  visitorFromPrefToken,
  visitorState,
  waitingRequests,
  type ActionResult,
} from "@/lib/server/visitors";

export type VoteTarget = { kind: "item" | "request"; id: string };
export type RequestDraft = { type: "feature" | "bug"; title: string; details: string; name?: string };
export type Fail = { ok: false; error: string; code?: string; needEmail?: true };

/**
 * Per-IP limits (limits.ts), on top of the per-address and per-visitor ones in visitors.ts. `cloudOnly`: the ones added
 * for the cloud, where anyone can make a board; a self-hosted board keeps just the two it always had (codes, guesses).
 * Votes, posts and subscribes are counted once the input checks out and the visitor is confirmed, so a typo or a
 * browser that isn't confirmed yet doesn't use up the IP's allowance.
 */
async function limit(name: string, w: Window, cloudOnly = false) {
  if (cloudOnly && mode() !== "cloud") return;
  if (!allow(`${name}:${clientIp(await headers())}`, w)) {
    throw new VisitorError("Too many tries from here. Wait a little and try again.", "throttled");
  }
}

async function host() {
  const h = await headers();
  return (h.get("x-forwarded-host") ?? h.get("host") ?? "localhost").split(",")[0].trim().toLowerCase();
}

/**
 * The board this host serves. A suspended one (scripts/suspend-board.mts) takes no votes, posts or sign-ups, but
 * `forEmailLinks` still finds it: the links in emails it already sent (preferences, unsubscribe, delete my data) keep
 * working, so nobody is stuck on a list.
 */
async function board(forEmailLinks = false) {
  const b = await boardForHost(await host());
  if (!b || (b.suspendedAt && !forEmailLinks)) throw new VisitorError("This board isn’t here any more.", "gone");
  return b;
}

async function me(b: { id: string }) {
  return visitorFromCookie((await cookies()).get(VISITOR_COOKIE)?.value, b.id);
}

async function run<R extends { ok: boolean }>(fn: () => Promise<R>): Promise<R | Fail> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof VisitorError) return { ok: false, error: error.message, code: error.code };
    if (error instanceof z.ZodError) return { ok: false, error: error.issues[0].message, code: "invalid" };
    console.error("[ductmap] Visitor action failed:", error);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

/** Votes change counts on the public page; serve the old page while the new one renders (cheap under load). */
const counts = (boardId: string) => revalidateTag(`board:${boardId}`, "max");

/**
 * One of the visitor's own requests waiting for approval: only they see it, on the Requests page. `created` is the
 * moment it was posted (ISO), written as a day in the reader's time zone.
 */
export type WaitingRequest = { id: string; type: "feature" | "bug"; title: string; description: string; created: string };

/**
 * Who this browser is on this board: what they've voted for, whether they get the changelog, their requests waiting
 * for approval, and the link to their email preferences. `visitor` is null when this browser isn't confirmed here.
 */
export async function visitorStatus() {
  return run(async () => {
    const b = await board();
    const v = await me(b);
    if (!v) return { ok: true as const, visitor: null };
    const [state, waiting, token] = await Promise.all([visitorState(b, v.id), waitingRequests(b, v.id), prefToken(v.id, b.id)]);
    return {
      ok: true as const,
      visitor: {
        ...state,
        waiting: waiting.map((r): WaitingRequest => ({ id: r.id, type: r.type, title: r.title, description: r.description, created: r.createdAt.toISOString() })),
        preferences: `/v/preferences?t=${encodeURIComponent(token)}`,
      },
    };
  });
}

const voteTarget = z.object({ kind: z.enum(["item", "request"]), id: z.uuid() });

export async function vote(target: VoteTarget, on = true) {
  return run(async () => {
    const b = await board();
    target = voteTarget.parse(target);
    const v = await me(b);
    if (!v) return { ok: false, error: "Confirm your email to vote.", needEmail: true as const };
    await limit("vote", LIMITS.votes, true);
    await setVote(b, v.id, target.kind, target.id, on);
    counts(b.id);
    return { ok: true, voted: on };
  });
}

const draft = z.object({
  type: z.enum(["feature", "bug"]),
  title: z.string().trim().min(3, "Give it a short title.").max(120, "Keep the title under 120 characters."),
  details: z.string().trim().max(5000, "That’s a lot of detail. Keep it under 5,000 characters."),
  /** Their name, asked the first time they post: the page shows it as "Maksym Z." (publicName). */
  name: z
    .string()
    .trim()
    .max(60, "Keep your name under 60 characters.")
    .refine((n) => !nameProblem(n), "Just your name, please: no links or addresses.")
    .optional(),
});

export async function postRequest(input: RequestDraft) {
  return run(async () => {
    const b = await board();
    const data = draft.parse(input);
    const v = await me(b);
    if (!v) return { ok: false, error: "Confirm your email to post.", needEmail: true as const };
    await limit("post", LIMITS.visitorPostsPerIp, true);
    const res = await createRequest(b, v.id, data);
    counts(b.id);
    return { ok: true, ...res };
  });
}

export async function subscribe() {
  return run(async () => {
    const b = await board();
    const v = await me(b);
    if (!v) return { ok: false, error: "Confirm your email to subscribe.", needEmail: true as const };
    await limit("subscribe", LIMITS.subscribes, true);
    return { ok: true, changelog: await subscribeVisitor(b, v.id) };
  });
}

/** Forgets the visitor in this browser ("Not you?"). Their votes stay. */
export async function forgetMe() {
  (await cookies()).delete(VISITOR_COOKIE);
  return { ok: true as const };
}

/** A suggestion under the title while someone writes a request: vote on it instead of posting it twice. */
export type SimilarMatch = {
  kind: "item" | "request";
  id: string;
  title: string;
  votes: number;
  /** "On the roadmap · Planned", "Request · Open". */
  label: string;
  tone: Tone;
  /** The roadmap status's kind (for its glyph); null for a request. */
  glyph: StatusKind | null;
};

const REQUEST_FROM_DB: Record<string, RequestStatus> = { new: "open", review: "review", accepted: "accepted", declined: "declined" };

/**
 * Similar requests and roadmap items while someone types a title: so they vote instead of posting it twice.
 * None when the owner turned suggestions off (Settings → Requests).
 */
export async function similar(title: string) {
  return run(async () => {
    const b = await board();
    await limit("similar", LIMITS.similar, true);
    const q = title.trim().slice(0, 200);
    if (q.length < 4 || !settingsWithDefaults(b.settings).requests.suggestDuplicates) return { ok: true as const, matches: [] as SimilarMatch[] };
    const [requests, roadmap] = await Promise.all([getRequests(b.id), getRoadmap(b.id)]);
    const statuses = new Map(roadmap.statuses.map((s) => [s.id, s]));
    const docs = [
      // an accepted request lives on as its roadmap item; suggest the item
      ...requests
        .filter((r) => !(r.status === "accepted" && r.itemId))
        .map((r) => ({ kind: "request" as const, id: r.id, title: r.title, description: r.description, votes: r.votes, status: r.status as string })),
      ...roadmap.items.map((i) => ({ kind: "item" as const, id: i.id, title: i.title, description: i.description, votes: i.votes, status: i.statusId })),
    ];
    const matches = rank({ title: q }, docs, matcher(docs))
      .filter((m) => m.score >= SUGGEST_SCORE)
      .slice(0, 3)
      .map(({ doc }): SimilarMatch => {
        const s = doc.kind === "item" ? statuses.get(doc.status) : undefined;
        if (s) return { kind: "item", id: doc.id, title: doc.title, votes: doc.votes, label: `On the roadmap · ${s.label}`, tone: s.color, glyph: s.kind };
        const r = REQUEST_STATUS[REQUEST_FROM_DB[doc.status] ?? "open"];
        return { kind: doc.kind, id: doc.id, title: doc.title, votes: doc.votes, label: `Request · ${r.label}`, tone: r.tone, glyph: null };
      });
    return { ok: true as const, matches };
  });
}

/* ---------- confirming an email ---------- */

const actionInput: z.ZodType<VisitorAction> = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("vote"), target: z.enum(["item", "request"]), id: z.uuid() }),
  z.object({ kind: z.literal("post"), type: z.enum(["feature", "bug"]), title: draft.shape.title, details: draft.shape.details, name: draft.shape.name }),
  z.object({ kind: z.literal("subscribe") }),
  z.object({ kind: z.literal("signin") }),
]);

/**
 * What they voted for, for the confirmation email ("You voted for …"). Only roadmap items, whose titles the team
 * wrote: request titles (and a new post's) are visitors' text, and the email may go to an address the requester
 * doesn't own, so repeating them would let anyone send their words through the board's mail server.
 */
async function actionTitle(boardId: string, act: VisitorAction) {
  if (act.kind !== "vote" || act.target !== "item") return null;
  const [row] = await db
    .select({ title: schema.items.title })
    .from(schema.items)
    .where(and(eq(schema.items.id, act.id), eq(schema.items.boardId, boardId), eq(schema.items.visibility, "public")));
  return row?.title ?? null;
}

/** Sends a code (and a link) for `action`. The email goes out after the response. */
export async function requestCode(email: string, action: VisitorAction) {
  return run(async () => {
    const b = await board();
    await limit("code", LIMITS.visitorCodes);
    const address = z.email("That doesn’t look like an email address.").max(254).parse(email.trim());
    const act = actionInput.parse(action);
    const { code, link } = await startConfirmation(b, address, act);
    // The board's own address, never the request's Host header: that header is the requester's to set, and a
    // confirmation link pointing elsewhere would hand the token to whoever controls that host.
    const url = `${boardOrigin(b)}/v/confirm?t=${encodeURIComponent(link)}`;
    const [mb, title] = await Promise.all([mailBoard(b), actionTitle(b.id, act)]);
    const mail = confirmEmail(mb, { action: act.kind, title, url, code, minutes: CODE_MINUTES });
    after(() => sendMail({ to: address, fromName: b.name, subject: mail.subject, html: mail.html, text: mail.text, headers: mail.headers }));
    return { ok: true, minutes: CODE_MINUTES };
  });
}

/** Confirms with the 6-digit code; runs the waiting action and remembers this browser. */
export async function confirmWithCode(email: string, code: string) {
  return run(async () => {
    const b = await board();
    await limit("confirm", LIMITS.visitorCodeTries);
    const done = await confirmCode(b, email, code);
    await remember(done.visitorId, b.id);
    counts(b.id);
    return { ok: true as const, result: done.result as ActionResult };
  });
}

export async function remember(visitorId: string, boardId: string) {
  const secure = (await headers()).get("x-forwarded-proto") === "https" || appUrl().startsWith("https://");
  (await cookies()).set(VISITOR_COOKIE, await visitorCookie(visitorId, boardId), {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
}

/* ---------- email preferences (links in emails carry a signed token) ---------- */

const prefsInput = z.object({ updates: z.boolean(), changelog: z.enum(["every", "weekly", "never"]) });

async function fromToken(token: string) {
  const b = await board(true);
  const v = await visitorFromPrefToken(token, b.id);
  if (!v) throw new VisitorError("This link doesn’t work any more.", "gone");
  return { b, v };
}

export async function loadPreferences(token: string) {
  return run(async () => {
    const { b, v } = await fromToken(token);
    return { ok: true, board: b.name, email: v.email, prefs: await readPreferences(v.id) };
  });
}

export async function updatePreferences(token: string, prefs: { updates: boolean; changelog: "every" | "weekly" | "never" }) {
  return run(async () => {
    const { b, v } = await fromToken(token);
    await savePreferences(b, v.id, prefsInput.parse(prefs));
    return { ok: true };
  });
}

/** Sets or clears their name, from the preferences page. Their requests show it at the page's next render. */
export async function updateName(token: string, name: string) {
  return run(async () => {
    const { b, v } = await fromToken(token);
    const clean = draft.shape.name.parse(name) || null;
    await limit("name", LIMITS.nameChanges);
    await setVisitorName(v.id, clean);
    counts(b.id);
    return { ok: true, name: clean };
  });
}

export async function unsubscribeFromAll(token: string) {
  return run(async () => {
    const { b, v } = await fromToken(token);
    return { ok: true, before: await unsubscribeAll(b, v.id) };
  });
}

export async function deleteMyData(token: string) {
  return run(async () => {
    const { b, v } = await fromToken(token);
    await deleteVisitor(b, v.id);
    // This browser's visitor cookie, if it was theirs, now points at nobody (visitorFromCookie finds no one). It's
    // left alone: changing a cookie re-renders the page in this action's response, and the preferences page would
    // swap its "Your data is deleted" for "This link doesn't work".
    counts(b.id);
    return { ok: true };
  });
}
