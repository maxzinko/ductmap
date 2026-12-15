import "server-only";
import { createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { and, count, desc, eq, gt, inArray, isNull, lt, notInArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { settingsWithDefaults, type VisitorAction } from "@/db/schema";
import { authSecret, mode } from "./instance";
import { LIMITS } from "./limits";
import { notifyTeamOfRequest } from "./notify";
import { sha256 } from "./secrets";

/**
 * Visitors: people outside the team who vote, post requests and subscribe. They never get an account or a
 * password. They confirm their email once, with a 6-digit code or a link, and the browser then keeps a signed
 * cookie for that board, so later votes count with one tap (prototypes/38-auth.html, #vote-confirm).
 *
 * Nothing a visitor asks for counts until the email is confirmed: the action waits in `visitor_codes` and runs on
 * confirmation. Email links (preferences, unsubscribe) carry their own signed token, so they work without the
 * cookie, from any device.
 */

export type Board = typeof schema.boards.$inferSelect;

export const VISITOR_COOKIE = "ductmap_visitor";
export const CODE_MINUTES = 15;
const MAX_TRIES = 5;
const RESEND_SECONDS = 30;
const CODES_PER_HOUR = LIMITS.visitorCodesPerAddress;

/* ---------- signed values: the visitor cookie and email-link tokens ---------- */

async function mac(kind: string, payload: string) {
  return createHmac("sha256", `${(await authSecret()).value}:${kind}`).update(payload).digest("base64url");
}

async function sign(kind: string, parts: string[]) {
  const payload = parts.join(".");
  return `${payload}.${await mac(kind, payload)}`;
}

async function unsign(kind: string, token: string | undefined | null, size: number): Promise<string[] | null> {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== size + 1) return null;
  const given = Buffer.from(parts.pop()!);
  const want = Buffer.from(await mac(kind, parts.join(".")));
  return given.length === want.length && timingSafeEqual(given, want) ? parts : null;
}

/** The cookie value that says "this browser is visitor X on board Y". */
export const visitorCookie = (visitorId: string, boardId: string) => sign("visitor", [visitorId, boardId]);

/** For links in emails: preferences and one-click unsubscribe. Doesn't expire; deleting the visitor ends it. */
export const prefToken = (visitorId: string, boardId: string) => sign("prefs", [visitorId, boardId]);

async function visitorFrom(kind: "visitor" | "prefs", token: string | undefined | null, boardId: string) {
  const parts = await unsign(kind, token, 2);
  if (!parts || parts[1] !== boardId) return null;
  const visitor = await db.query.visitors.findFirst({
    where: and(eq(schema.visitors.id, parts[0]), eq(schema.visitors.boardId, boardId)),
  });
  return visitor?.verifiedAt ? visitor : null;
}

/** The confirmed visitor behind a cookie value, on this board, or null. */
export const visitorFromCookie = (value: string | undefined | null, boardId: string) => visitorFrom("visitor", value, boardId);
export const visitorFromPrefToken = (token: string | undefined | null, boardId: string) => visitorFrom("prefs", token, boardId);

/* ---------- confirming an email ---------- */

export class VisitorError extends Error {
  constructor(
    message: string,
    readonly code: "throttled" | "invalid" | "expired" | "tries" | "gone",
  ) {
    super(message);
  }
}

const normalEmail = (email: string) => email.trim().toLowerCase();

/**
 * Starts a confirmation: finds or creates the visitor, stores the action, and returns the code and link token to
 * email. Throttled per address (one email per 30 s, six an hour).
 */
export async function startConfirmation(board: Board, rawEmail: string, action: VisitorAction) {
  const email = normalEmail(rawEmail);
  return db.transaction(async (tx) => {
    // Requests for one address queue up here, so parallel requests can't all pass the checks below.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`visitor-code:${board.id}:${email}`}))`);
    await tx.insert(schema.visitors).values({ boardId: board.id, email }).onConflictDoNothing();
    const visitor = (await tx.query.visitors.findFirst({
      where: and(eq(schema.visitors.boardId, board.id), sql`lower(${schema.visitors.email}) = ${email}`),
    }))!;

    const [last] = await tx
      .select({ at: schema.visitorCodes.createdAt })
      .from(schema.visitorCodes)
      .where(eq(schema.visitorCodes.visitorId, visitor.id))
      .orderBy(desc(schema.visitorCodes.createdAt))
      .limit(1);
    if (last && Date.now() - last.at.getTime() < RESEND_SECONDS * 1000) {
      throw new VisitorError("We just sent you a code. Give it a moment, or check your spam folder.", "throttled");
    }
    const hourAgo = new Date(Date.now() - 3600_000);
    const [{ n }] = await tx
      .select({ n: count() })
      .from(schema.visitorCodes)
      .where(and(eq(schema.visitorCodes.visitorId, visitor.id), gt(schema.visitorCodes.createdAt, hourAgo)));
    if (n >= CODES_PER_HOUR) throw new VisitorError("That’s a lot of codes for one address. Try again in an hour.", "throttled");
    // A ceiling for the whole board, so nobody can turn its email into a firehose with many addresses. Lower in the
    // cloud while the owner hasn't verified their email: a board made in a minute shouldn't email hundreds of strangers.
    // Locked per board (always after the per-address lock), so a burst to many addresses can't all read the same count.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`visitor-codes:${board.id}`}))`);
    const [{ all }] = await tx
      .select({ all: count() })
      .from(schema.visitorCodes)
      .where(and(eq(schema.visitorCodes.boardId, board.id), gt(schema.visitorCodes.createdAt, hourAgo)));
    if (all >= (await codesPerBoard(tx, board))) throw new VisitorError("We’re sending a lot of codes right now. Try again in a little while.", "throttled");

    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    const link = randomBytes(24).toString("base64url");
    await tx.insert(schema.visitorCodes).values({
      boardId: board.id,
      visitorId: visitor.id,
      codeHash: sha256(`${visitor.id}:${code}`),
      linkHash: sha256(link),
      action,
      expiresAt: new Date(Date.now() + CODE_MINUTES * 60_000),
    });
    return { visitor, code, link };
  });
}

/** How many confirmation emails the board may send an hour (limits.ts). */
async function codesPerBoard(tx: Pick<typeof db, "select">, board: { id: string; createdAt: Date }) {
  if (mode() !== "cloud") return LIMITS.visitorCodesPerBoard;
  const boardId = board.id;
  const [verified] = await tx
    .select({ id: schema.users.id })
    .from(schema.members)
    .innerJoin(schema.users, eq(schema.users.id, schema.members.userId))
    .where(and(eq(schema.members.boardId, boardId), eq(schema.members.role, "owner"), eq(schema.users.emailVerified, true)))
    .limit(1);
  if (!verified) return LIMITS.visitorCodesPerUnverifiedBoard;
  // A board made in the last week hasn't got a crowd yet: a lower ceiling until it has been around a while.
  const young = Date.now() - board.createdAt.getTime() < LIMITS.newBoardDays * 86_400_000;
  return young ? Math.min(LIMITS.visitorCodesPerNewBoard, LIMITS.visitorCodesPerBoard) : LIMITS.visitorCodesPerBoard;
}

type Pending = typeof schema.visitorCodes.$inferSelect;

/**
 * Throws the error the action would, before the code is spent. Mostly for posts: someone at the hourly limit, or on a
 * board that switched Requests off for a moment, keeps the code and can try again while it's valid. (A code belongs
 * to one action, so for an archived idea this only means a clear message.) runAction checks again under its locks.
 */
async function precheck(board: Board, visitorId: string, action: VisitorAction) {
  if (action.kind === "vote" && !(await votable(board, action.target, action.id))) throw new VisitorError("That idea isn’t open for votes any more.", "gone");
  if (action.kind === "post") {
    if (!settingsWithDefaults(board.settings).sections.requests) throw new VisitorError("This board isn’t taking requests right now.", "gone");
    if ((await postsThisHour(visitorId)) >= POSTS_PER_HOUR) throw new VisitorError(TOO_MANY_POSTS, "throttled");
  }
}

async function finish(board: Board, pending: Pending) {
  await db.update(schema.visitorCodes).set({ usedAt: new Date() }).where(eq(schema.visitorCodes.id, pending.id));
  // Any other open codes for this visitor are spent too: one confirmation per request for a code.
  await db
    .update(schema.visitorCodes)
    .set({ usedAt: new Date() })
    .where(and(eq(schema.visitorCodes.visitorId, pending.visitorId), isNull(schema.visitorCodes.usedAt)));
  await db
    .update(schema.visitors)
    .set({ verifiedAt: sql`coalesce(${schema.visitors.verifiedAt}, now())` })
    .where(eq(schema.visitors.id, pending.visitorId));
  const result = await runAction(board, pending.visitorId, pending.action);
  return { visitorId: pending.visitorId, action: pending.action, result };
}

/**
 * Confirms with the 6-digit code typed on the same page. Each try is counted in the same statement that checks the
 * limit, and a right code claims the confirmation atomically, so parallel guesses can't get past five tries and two
 * right answers at once can't both run the action.
 */
const RAN_OUT = "That code ran out. We can send a new one.";

export async function confirmCode(board: Board, rawEmail: string, code: string) {
  const email = normalEmail(rawEmail);
  const visitor = await db.query.visitors.findFirst({
    where: and(eq(schema.visitors.boardId, board.id), sql`lower(${schema.visitors.email}) = ${email}`),
  });
  // Same answer as a code that ran out, so an address with no open code looks the same whether or not it's been here.
  if (!visitor) throw new VisitorError(RAN_OUT, "expired");
  const [latest] = await db
    .select({ id: schema.visitorCodes.id })
    .from(schema.visitorCodes)
    .where(and(eq(schema.visitorCodes.visitorId, visitor.id), isNull(schema.visitorCodes.usedAt)))
    .orderBy(desc(schema.visitorCodes.createdAt))
    .limit(1);
  if (!latest) throw new VisitorError(RAN_OUT, "expired");

  const [tried] = await db
    .update(schema.visitorCodes)
    .set({ attempts: sql`${schema.visitorCodes.attempts} + 1` })
    .where(
      and(
        eq(schema.visitorCodes.id, latest.id),
        isNull(schema.visitorCodes.usedAt),
        gt(schema.visitorCodes.expiresAt, new Date()),
        lt(schema.visitorCodes.attempts, MAX_TRIES),
      ),
    )
    .returning();
  if (!tried) {
    const row = await db.query.visitorCodes.findFirst({ where: eq(schema.visitorCodes.id, latest.id) });
    if (row && row.attempts >= MAX_TRIES) throw new VisitorError("Too many tries. Ask for a new code.", "tries");
    throw new VisitorError(RAN_OUT, "expired");
  }

  const given = Buffer.from(sha256(`${visitor.id}:${code.replace(/\D/g, "")}`));
  const want = Buffer.from(tried.codeHash);
  if (given.length !== want.length || !timingSafeEqual(given, want)) {
    const last = tried.attempts >= MAX_TRIES;
    throw new VisitorError(last ? "Too many tries. Ask for a new code." : "That code doesn’t match. Check the email and try again.", last ? "tries" : "invalid");
  }

  await precheck(board, tried.visitorId, tried.action);
  const [claimed] = await db
    .update(schema.visitorCodes)
    .set({ usedAt: new Date() })
    .where(and(eq(schema.visitorCodes.id, tried.id), isNull(schema.visitorCodes.usedAt)))
    .returning();
  if (!claimed) throw new VisitorError("That code was already used.", "expired");
  return finish(board, claimed);
}

/** Confirms with the link from the email (works on any device). */
export async function confirmLink(board: Board, link: string) {
  const open = await db.query.visitorCodes.findFirst({
    where: and(eq(schema.visitorCodes.linkHash, sha256(link)), eq(schema.visitorCodes.boardId, board.id), isNull(schema.visitorCodes.usedAt)),
  });
  if (open) await precheck(board, open.visitorId, open.action);
  const [pending] = await db
    .update(schema.visitorCodes)
    .set({ usedAt: new Date() })
    .where(
      and(
        eq(schema.visitorCodes.linkHash, sha256(link)),
        eq(schema.visitorCodes.boardId, board.id),
        isNull(schema.visitorCodes.usedAt),
        gt(schema.visitorCodes.expiresAt, new Date()),
      ),
    )
    .returning();
  if (!pending) throw new VisitorError("This link ran out or was already used.", "expired");
  return finish(board, pending);
}

/* ---------- what visitors do ---------- */

export type ActionResult =
  | { kind: "vote"; target: "item" | "request"; id: string; voted: true }
  | { kind: "post"; requestId: string; pending: boolean }
  | { kind: "subscribe"; changelog: "every" | "weekly" }
  | { kind: "signin" };

/** An item or request visitors can vote on: public, on this board, not archived / merged / waiting for approval. */
async function votable(board: Board, target: "item" | "request", id: string) {
  if (target === "item") {
    const item = await db.query.items.findFirst({
      where: and(eq(schema.items.id, id), eq(schema.items.boardId, board.id), eq(schema.items.visibility, "public"), isNull(schema.items.archivedAt)),
    });
    return !!item;
  }
  const request = await db.query.requests.findFirst({
    where: and(eq(schema.requests.id, id), eq(schema.requests.boardId, board.id), notInArray(schema.requests.status, ["merged", "pending"])),
  });
  return !!request;
}

export async function setVote(board: Board, visitorId: string, target: "item" | "request", id: string, on: boolean) {
  if (!(await votable(board, target, id))) throw new VisitorError("That idea isn’t open for votes any more.", "gone");
  const column = target === "item" ? schema.votes.itemId : schema.votes.requestId;
  if (on) {
    try {
      await db
        .insert(schema.votes)
        .values({ boardId: board.id, visitorId, confirmed: true, ...(target === "item" ? { itemId: id } : { requestId: id }) })
        .onConflictDoUpdate({ target: [schema.votes.visitorId, column], set: { confirmed: true } });
    } catch (error) {
      // Deleted between the check and the vote (a foreign key violation): the same answer as an idea that's gone.
      const e = error as { code?: string; cause?: { code?: string } } | null;
      if ((e?.code ?? e?.cause?.code) === "23503") throw new VisitorError("That idea isn’t open for votes any more.", "gone");
      throw error;
    }
  } else {
    await db.delete(schema.votes).where(and(eq(schema.votes.visitorId, visitorId), eq(column, id)));
  }
}

const subscriptionDefault = (board: Board) => (settingsWithDefaults(board.settings).changelog.digest === "weekly" ? "weekly" : "every");

/**
 * Turns on the changelog by email. Someone already getting it keeps their choice (every post or weekly); someone who
 * had unsubscribed from everything gets the changelog back but not update emails, which they turned off.
 */
export async function subscribe(board: Board, visitorId: string) {
  const fallback = subscriptionDefault(board);
  const [row] = await db
    .insert(schema.subscriptions)
    .values({ visitorId, boardId: board.id, changelog: fallback })
    .onConflictDoUpdate({
      target: schema.subscriptions.visitorId,
      set: {
        changelog: sql`case when ${schema.subscriptions.changelog} <> 'never' and ${schema.subscriptions.unsubscribedAt} is null then ${schema.subscriptions.changelog} else ${fallback}::changelog_emails end`,
        updates: sql`case when ${schema.subscriptions.unsubscribedAt} is not null then false else ${schema.subscriptions.updates} end`,
        unsubscribedAt: null,
      },
    })
    .returning({ changelog: schema.subscriptions.changelog });
  return row.changelog === "weekly" ? "weekly" : "every";
}

const POSTS_PER_HOUR = LIMITS.visitorPosts;
const TOO_MANY_POSTS = "That’s a lot of ideas in one hour. Thank you! Try again a little later.";

async function postsThisHour(visitorId: string, tx: Pick<typeof db, "select"> = db) {
  const [{ n }] = await tx
    .select({ n: count() })
    .from(schema.requests)
    .where(and(eq(schema.requests.authorId, visitorId), gt(schema.requests.createdAt, new Date(Date.now() - 3600_000))));
  return n;
}

/**
 * Posts a request from a confirmed visitor: public as `new`, or `pending` when the board approves posts first. Every
 * way in ends here (a confirmed browser posting, the code, the emailed link), so this is where the team hears of it.
 */
export async function postRequest(board: Board, visitorId: string, input: { type: "feature" | "bug"; title: string; details: string; name?: string }) {
  const settings = settingsWithDefaults(board.settings);
  if (!settings.sections.requests) throw new VisitorError("This board isn’t taking requests right now.", "gone");
  const pending = settings.requests.whoCanPost === "approve";
  const posted = await db.transaction(async (tx) => {
    // One visitor's posts queue up here, so parallel posts can't all pass the hourly limit.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`visitor-post:${visitorId}`}))`);
    if ((await postsThisHour(visitorId, tx)) >= POSTS_PER_HOUR) throw new VisitorError(TOO_MANY_POSTS, "throttled");
    // The name they gave with it (asked the first time): theirs on every request, and in emails' "Hi Maksym".
    const name = input.name?.trim();
    if (name) await tx.update(schema.visitors).set({ name }).where(eq(schema.visitors.id, visitorId));
    const [request] = await tx
      .insert(schema.requests)
      .values({
        boardId: board.id,
        type: input.type,
        title: input.title,
        description: input.details,
        status: pending ? "pending" : "new",
        authorId: visitorId,
      })
      .returning({ id: schema.requests.id });
    // The author counts as the first vote.
    await tx.insert(schema.votes).values({ boardId: board.id, visitorId, requestId: request.id, confirmed: true });
    return { requestId: request.id, pending };
  });
  // Queued once the post is in, so the outbox sends it (and retries) after the visitor's response. A failure here
  // costs the team an email, never the visitor their post.
  try {
    await notifyTeamOfRequest(board, posted.requestId);
  } catch (error) {
    console.error("[ductmap] Couldn't queue the new-request email for the team:", error);
  }
  return posted;
}

export async function runAction(board: Board, visitorId: string, action: VisitorAction): Promise<ActionResult> {
  switch (action.kind) {
    case "vote":
      await setVote(board, visitorId, action.target, action.id, true);
      return { kind: "vote", target: action.target, id: action.id, voted: true };
    case "post": {
      const { requestId, pending } = await postRequest(board, visitorId, action);
      return { kind: "post", requestId, pending };
    }
    case "subscribe":
      return { kind: "subscribe", changelog: await subscribe(board, visitorId) };
    case "signin":
      return { kind: "signin" };
  }
}

/** What this visitor has done on the board: for the vote buttons and the subscribe card. */
export async function visitorState(board: Board, visitorId: string) {
  const [visitor, votes, sub, posted] = await Promise.all([
    db.query.visitors.findFirst({ where: eq(schema.visitors.id, visitorId) }),
    db
      .select({ itemId: schema.votes.itemId, requestId: schema.votes.requestId })
      .from(schema.votes)
      .where(and(eq(schema.votes.visitorId, visitorId), eq(schema.votes.boardId, board.id), eq(schema.votes.confirmed, true))),
    db.query.subscriptions.findFirst({ where: eq(schema.subscriptions.visitorId, visitorId) }),
    db
      .select({ id: schema.requests.id })
      .from(schema.requests)
      .where(and(eq(schema.requests.authorId, visitorId), eq(schema.requests.boardId, board.id), inArray(schema.requests.status, ["pending"]))),
  ]);
  return {
    email: visitor?.email ?? null,
    name: visitor?.name ?? null,
    items: votes.flatMap((v) => (v.itemId ? [v.itemId] : [])),
    requests: votes.flatMap((v) => (v.requestId ? [v.requestId] : [])),
    subscribed: !!sub && !sub.unsubscribedAt && sub.changelog !== "never",
    /** Their own requests still waiting for approval (only they see these). */
    waiting: posted.map((p) => p.id),
  };
}

/** Their name (null: none), from the preferences page. It shows on their requests as "Maksym Z." (publicName). */
export async function setVisitorName(visitorId: string, name: string | null) {
  await db.update(schema.visitors).set({ name }).where(eq(schema.visitors.id, visitorId));
}

/** Email preferences, read for the preferences page. */
export async function preferences(visitorId: string) {
  const sub = await db.query.subscriptions.findFirst({ where: eq(schema.subscriptions.visitorId, visitorId) });
  return {
    updates: sub ? sub.updates && !sub.unsubscribedAt : true,
    changelog: sub && !sub.unsubscribedAt ? sub.changelog : ("never" as const),
    unsubscribed: !!sub?.unsubscribedAt,
  };
}

/** Emails about requests and items a visitor follows; the rest of the outbox kinds are changelog mail. */
const UPDATE_KINDS = ["shipped", "planned", "review", "declined", "merged", "reply"];

/**
 * Stops queued, unsent email this visitor no longer wants. Recipients are picked when an email is queued (a
 * scheduled post can sit there for days), so a later unsubscribe has to reach into the outbox too.
 */
async function cancelQueued(visitorId: string, kinds: string[]) {
  if (!kinds.length) return;
  await db
    .update(schema.outbox)
    .set({ cancelledAt: new Date() })
    .where(
      and(eq(schema.outbox.visitorId, visitorId), inArray(schema.outbox.kind, kinds), isNull(schema.outbox.sentAt), isNull(schema.outbox.cancelledAt)),
    );
}

export async function savePreferences(board: Board, visitorId: string, prefs: { updates: boolean; changelog: "every" | "weekly" | "never" }) {
  await cancelQueued(visitorId, [
    ...(prefs.updates ? [] : UPDATE_KINDS),
    ...(prefs.changelog === "every" ? [] : ["post"]),
    ...(prefs.changelog === "weekly" ? [] : ["digest"]),
  ]);
  await db
    .insert(schema.subscriptions)
    .values({ visitorId, boardId: board.id, updates: prefs.updates, changelog: prefs.changelog, unsubscribedAt: null })
    .onConflictDoUpdate({ target: schema.subscriptions.visitorId, set: { updates: prefs.updates, changelog: prefs.changelog, unsubscribedAt: null } });
}

/** One-click unsubscribe from everything. Returns what they had, so Undo can put it back. */
export async function unsubscribeAll(board: Board, visitorId: string) {
  const before = await preferences(visitorId);
  await cancelQueued(visitorId, [...UPDATE_KINDS, "post", "digest"]);
  await db
    .insert(schema.subscriptions)
    .values({ visitorId, boardId: board.id, updates: false, changelog: "never", unsubscribedAt: new Date() })
    .onConflictDoUpdate({ target: schema.subscriptions.visitorId, set: { unsubscribedAt: new Date() } });
  return before;
}

/**
 * "Delete my data": the visitor, their votes, codes and subscription go; requests they posted stay (they belong to
 * the board's conversation) but lose their author.
 */
export async function deleteVisitor(board: Board, visitorId: string) {
  await db.delete(schema.visitors).where(and(eq(schema.visitors.id, visitorId), eq(schema.visitors.boardId, board.id)));
}

/** Their own requests still waiting for approval, with what the page needs to show them (only to their author). */
export async function waitingRequests(board: Board, visitorId: string) {
  return db
    .select({
      id: schema.requests.id,
      type: schema.requests.type,
      title: schema.requests.title,
      description: schema.requests.description,
      createdAt: schema.requests.createdAt,
    })
    .from(schema.requests)
    .where(and(eq(schema.requests.authorId, visitorId), eq(schema.requests.boardId, board.id), eq(schema.requests.status, "pending")))
    .orderBy(desc(schema.requests.createdAt));
}

/** What we keep about a visitor, by title: "What we have" on the preferences page and the delete confirm. */
export async function visitorData(board: Board, visitorId: string) {
  const mine = and(eq(schema.votes.visitorId, visitorId), eq(schema.votes.boardId, board.id), eq(schema.votes.confirmed, true));
  const [itemVotes, requestVotes, posted] = await Promise.all([
    db
      .select({ title: schema.items.title })
      .from(schema.votes)
      .innerJoin(schema.items, eq(schema.items.id, schema.votes.itemId))
      .where(mine)
      .orderBy(desc(schema.votes.createdAt)),
    db
      .select({ title: schema.requests.title })
      .from(schema.votes)
      .innerJoin(schema.requests, eq(schema.requests.id, schema.votes.requestId))
      // the first vote on their own request comes with posting it; that one shows under "posted"
      .where(and(mine, sql`${schema.requests.authorId} is distinct from ${visitorId}`, notInArray(schema.requests.status, ["merged"])))
      .orderBy(desc(schema.votes.createdAt)),
    db
      .select({ title: schema.requests.title })
      .from(schema.requests)
      .where(and(eq(schema.requests.authorId, visitorId), eq(schema.requests.boardId, board.id), notInArray(schema.requests.status, ["merged"])))
      .orderBy(desc(schema.requests.createdAt)),
  ]);
  return { votes: [...itemVotes, ...requestVotes].map((v) => v.title), posted: posted.map((p) => p.title) };
}

/**
 * What an emailed link was for, even when it ran out or was already used, so the page it lands on can offer a fresh
 * one for the same thing. Null for a link that never existed.
 */
export async function linkAction(board: Board, link: string): Promise<VisitorAction | null> {
  if (!link) return null;
  const row = await db.query.visitorCodes.findFirst({
    where: and(eq(schema.visitorCodes.linkHash, sha256(link)), eq(schema.visitorCodes.boardId, board.id)),
    columns: { action: true },
  });
  return row?.action ?? null;
}
