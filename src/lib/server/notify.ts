import "server-only";
import { and, asc, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@/db";
import { settingsWithDefaults, type PostArt } from "@/db/schema";
import {
  digestEmail,
  mergedEmail,
  plannedEmail,
  postEmail,
  postNotes,
  replyEmail,
  reviewEmail,
  shippedEmail,
  declinedEmail,
  type BuiltMail,
  type MailBoard,
  type MailTo,
  type Reason,
  mailTarget,
} from "@/lib/emails/visitor";
import type { NoteTag } from "@/lib/post-body";
import type { Swatch } from "@/lib/palette";
import { newRequestEmail } from "./emails";
import { appUrl } from "./instance";
import { ABOUT, enqueue, UNDO_WINDOW, type Outgoing } from "./outbox";
import { prefToken } from "./visitors";

/**
 * Close the loop: who hears about a decision, and queuing their emails (prototypes 30, 32, 33, 37).
 *
 * Rules, the same for every decision:
 * - Only confirmed visitors (a verified email, a confirmed vote).
 * - Updates (shipped, planned, review, declined, merged, reply) need `subscriptions.updates` and no unsubscribe. A
 *   visitor without a subscription row gets them: updates are on until they say otherwise.
 * - The changelog needs a subscription row with `changelog` "every" (a post) or "weekly" (the digest).
 * - One email per person per decision, and the same news once: nobody hears twice that an item shipped or got
 *   planned, or about a post (the outbox remembers what each email was `about`; cancelled ones don't count).
 * - Emails after a decision wait `UNDO_WINDOW` in the outbox under the decision's group, so its Undo can
 *   `cancelGroup()` them before anyone is emailed.
 *
 * The team hears about one thing here too: a new request (`notifyTeamOfRequest`), so it gets the same queue.
 */

type Board = typeof schema.boards.$inferSelect;
const { visitors, votes, requests, subscriptions, outbox, items, statuses, posts, postItems, boards, members, users } = schema;

/* ---------- pure rules (tested) ---------- */

export type Sub = { updates: boolean; changelog: "every" | "weekly" | "never"; unsubscribedAt: Date | null } | null;

/** One way a visitor is connected to what happened: a vote, or being the request's author. */
export type Candidate = {
  visitorId: string;
  email: string;
  name: string | null;
  verified: boolean;
  sub: Sub;
  reason: Reason;
  /** When they voted or posted. */
  at: Date | null;
  /** The item or request this connection is through. */
  on?: string | null;
};

export const wantsUpdates = (sub: Sub) => !sub || (sub.updates && !sub.unsubscribedAt);
export const wantsChangelog = (sub: Sub, mode: "every" | "weekly") => !!sub && !sub.unsubscribedAt && sub.changelog === mode;

/**
 * Collapses connections to one recipient per person (by visitor and by address): the author's connection wins over
 * a vote, then the earliest. Drops unconfirmed visitors, people who don't want this kind of email, and `skip`.
 */
export function pick(cands: Candidate[], wants: (sub: Sub) => boolean, skip: Set<string> = new Set()): Candidate[] {
  const best = new Map<string, Candidate>();
  for (const c of cands) {
    if (!c.verified || skip.has(c.visitorId) || !wants(c.sub)) continue;
    const prev = best.get(c.visitorId);
    const better =
      !prev ||
      (c.reason === "posted" && prev.reason !== "posted") ||
      (c.reason === prev.reason && (c.at?.getTime() ?? Infinity) < (prev.at?.getTime() ?? Infinity));
    if (better) best.set(c.visitorId, c);
  }
  const seen = new Set<string>();
  return [...best.values()].filter((c) => {
    const key = c.email.trim().toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Everyone who asked for something, in the order they asked (first vote or post): "you were the 4th of 66". */
export function rankOf(cands: Candidate[]): { rank: Map<string, number>; of: number } {
  const first = new Map<string, number>();
  for (const c of cands) {
    const t = c.at?.getTime() ?? Infinity;
    if (!c.verified) continue;
    if (!first.has(c.visitorId) || t < first.get(c.visitorId)!) first.set(c.visitorId, t);
  }
  const order = [...first.entries()].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]));
  return { rank: new Map(order.map(([id], i) => [id, i + 1])), of: order.length };
}

/**
 * The digest week for `now` (server time): it goes out from Monday 09:00 and covers the week before, Monday 00:00 to
 * Monday 00:00. Before Monday 09:00 this week, nothing is due yet.
 */
export function digestWeek(now: Date): { from: Date; until: Date; key: string } | null {
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
  const due = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate(), 9);
  if (now < due) return null;
  const from = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() - 7);
  const key = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, "0")}-${String(monday.getDate()).padStart(2, "0")}`;
  return { from, until: monday, key };
}

/* ---------- the board as emails show it ---------- */

/** Where a board's emails link to: its own domain, its cloud subdomain, or this instance (APP_URL). */
export function boardOrigin(board: Pick<Board, "slug" | "customDomain">) {
  if (board.customDomain) return `https://${board.customDomain}`;
  const root = process.env.ROOT_DOMAIN;
  if (process.env.DUCTMAP_MODE === "cloud" && root) return `https://${board.slug}.${root}`;
  return appUrl();
}

export async function mailBoard(board: Board): Promise<MailBoard> {
  const origin = boardOrigin(board);
  const settings = settingsWithDefaults(board.settings);
  const rows = await db
    .select({ kind: statuses.kind, label: statuses.label, color: statuses.color, hidden: statuses.hidden })
    .from(statuses)
    .where(eq(statuses.boardId, board.id))
    .orderBy(asc(statuses.position));
  return {
    name: board.name,
    slug: board.slug,
    tagline: board.tagline,
    color: board.brandColor,
    logoUrl: board.logoUrl ? (board.logoUrl.startsWith("/") ? `${origin}${board.logoUrl}` : board.logoUrl) : null,
    origin,
    host: new URL(origin).host,
    plan: board.plan,
    footer: settings.emailFooter,
    websiteUrl: board.websiteUrl,
    sections: settings.sections,
    statuses: rows,
  };
}

export const links = {
  item: (b: MailBoard, id: string) => `${b.origin}/?item=${id}`,
  request: (b: MailBoard, id: string) => `${b.origin}/requests?request=${id}`,
  post: (b: MailBoard, id: string) => `${b.origin}/changelog#entry-${id}`,
};

async function mailTo(b: MailBoard, boardId: string, c: Pick<Candidate, "visitorId" | "name">): Promise<MailTo> {
  const t = encodeURIComponent(await prefToken(c.visitorId, boardId));
  return { name: c.name, unsubscribe: `${b.origin}/v/unsubscribe?t=${t}`, preferences: `${b.origin}/v/preferences?t=${t}` };
}

/* ---------- who's connected (queries) ---------- */

type Row = {
  visitor_id: string;
  email: string;
  name: string | null;
  verified_at: Date | null;
  updates: boolean | null;
  changelog: "every" | "weekly" | "never" | null;
  unsubscribed_at: Date | null;
  at: Date | string | null;
  posted: boolean;
  on_id: string | null;
};

const date = (d: Date | string | null) => (d == null ? null : d instanceof Date ? d : new Date(d));

/** Joins connections (visitor_id, at, posted, on_id) to the visitor and their subscription. */
async function connected(source: SQL): Promise<Candidate[]> {
  const rows = await db.execute<Row>(sql`
    select v.id as visitor_id, v.email, v.name, v.verified_at, s.updates, s.changelog, s.unsubscribed_at, x.at, x.posted, x.on_id
      from (${source}) x
      join ${visitors} v on v.id = x.visitor_id
      left join ${subscriptions} s on s.visitor_id = v.id
  `);
  return [...rows].map((r) => ({
    visitorId: r.visitor_id,
    email: r.email,
    name: r.name,
    verified: !!r.verified_at,
    sub: r.updates == null ? null : { updates: r.updates, changelog: r.changelog ?? "never", unsubscribedAt: date(r.unsubscribed_at) },
    reason: r.posted ? "posted" : "voted",
    at: date(r.at),
    on: r.on_id,
  }));
}

const idList = (ids: string[]) =>
  sql.join(
    ids.map((id) => sql`${id}::uuid`),
    sql`, `,
  );

/** Confirmed voters of items, plus the voters and authors of the requests accepted onto them. `on` is the item. */
export async function itemPeople(boardId: string, itemIds: string[]): Promise<Candidate[]> {
  if (!itemIds.length) return [];
  const ids = idList(itemIds);
  return connected(sql`
    select vo.visitor_id, vo.created_at as at, false as posted, vo.item_id as on_id from ${votes} vo
     where vo.board_id = ${boardId} and vo.confirmed and vo.item_id in (${ids})
    union all
    select vo.visitor_id, vo.created_at, coalesce(r.author_id = vo.visitor_id, false), r.item_id from ${votes} vo
      join ${requests} r on r.id = vo.request_id
     where vo.board_id = ${boardId} and vo.confirmed and r.item_id in (${ids})
    union all
    select r.author_id, r.created_at, true, r.item_id from ${requests} r
     where r.board_id = ${boardId} and r.item_id in (${ids}) and r.author_id is not null
  `);
}

/** A request's confirmed voters (`voters`) and its author (`author`). `on` is the request. */
export async function requestPeople(boardId: string, requestId: string, opts: { voters: boolean; author: boolean; voteIds?: string[] }): Promise<Candidate[]> {
  const parts: SQL[] = [];
  if (opts.voters)
    parts.push(sql`
      select vo.visitor_id, vo.created_at as at, coalesce(r.author_id = vo.visitor_id, false) as posted, r.id as on_id from ${votes} vo
        join ${requests} r on r.id = ${requestId}
       where vo.board_id = ${boardId} and vo.confirmed and vo.request_id = ${requestId}`);
  if (opts.voteIds?.length)
    parts.push(sql`
      select vo.visitor_id, vo.created_at as at, false as posted, ${requestId}::uuid as on_id from ${votes} vo
       where vo.board_id = ${boardId} and vo.confirmed and vo.id in (${idList(opts.voteIds)})`);
  if (opts.author)
    parts.push(sql`
      select r.author_id as visitor_id, r.created_at as at, true as posted, r.id as on_id from ${requests} r
       where r.board_id = ${boardId} and r.id = ${requestId} and r.author_id is not null`);
  if (!parts.length) return [];
  return connected(sql.join(parts, sql` union all `));
}

/** Changelog subscribers on `mode`. */
export async function subscribers(boardId: string, mode: "every" | "weekly"): Promise<Candidate[]> {
  const people = await connected(sql`
    select s.visitor_id, null::timestamptz as at, false as posted, null::uuid as on_id from ${subscriptions} s
     where s.board_id = ${boardId} and s.changelog = ${mode} and s.unsubscribed_at is null`);
  return people.filter((p) => wantsChangelog(p.sub, mode));
}

/**
 * Visitors who already got (or are about to get) a `kind` email about `ref`. Cancelled emails don't count, so an
 * undone decision can be made again.
 */
export async function alreadyTold(boardId: string, kinds: string[], ref: string): Promise<Set<string>> {
  const rows = await db
    .select({ id: outbox.visitorId })
    .from(outbox)
    .where(
      and(
        eq(outbox.boardId, boardId),
        inArray(outbox.kind, kinds),
        isNull(outbox.cancelledAt),
        sql`${outbox.visitorId} is not null`,
        sql`${outbox.headers}->>${ABOUT} like ${`% ${ref} %`}`,
      ),
    );
  return new Set(rows.map((r) => r.id!));
}

/* ---------- queuing ---------- */

type Built = { c: Candidate; mail: BuiltMail };

/**
 * Queues emails about requests only while those requests exist. Their rows are locked FOR KEY SHARE in the same
 * transaction as the insert, and deleting a request locks its row FOR UPDATE and then cancels what's queued about it
 * (src/lib/server/ops/requests.ts, `deleteRequest`). So a delete either waits until these are in and cancels them,
 * or went through first and nothing is queued. Returns how many were queued.
 */
export async function enqueueAboutRequests(boardId: string, requestIds: string[], mails: Outgoing[]) {
  if (!mails.length) return 0;
  const ids = [...new Set(requestIds)].sort();
  return db.transaction(async (tx) => {
    const there = await tx
      .select({ id: requests.id })
      .from(requests)
      .where(and(eq(requests.boardId, boardId), inArray(requests.id, ids)))
      .orderBy(requests.id)
      .for("key share");
    if (there.length !== ids.length) return 0;
    return enqueue(mails, tx);
  });
}

async function queue(
  board: Board,
  kind: string,
  list: Built[],
  opts: {
    group: string;
    delay?: number;
    about: (c: Candidate) => string[];
    replyTo?: string | null;
    /** The requests these emails are about: queued only while they exist (`enqueueAboutRequests`). */
    requests?: string[];
  },
) {
  // A suspended board emails no visitors (scripts/suspend-board.mts): nothing is queued, so the outbox doesn't fill
  // with rows the worker would only cancel.
  if (board.suspendedAt) return 0;
  const mails: Outgoing[] = list.map(({ c, mail }) => ({
    kind,
    to: c.email,
    subject: mail.subject,
    html: mail.html,
    text: mail.text,
    headers: mail.headers,
    fromName: board.name,
    replyTo: opts.replyTo ?? undefined,
    boardId: board.id,
    visitorId: c.visitorId,
    group: opts.group,
    delay: opts.delay ?? UNDO_WINDOW,
    about: opts.about(c),
  }));
  return opts.requests ? enqueueAboutRequests(board.id, opts.requests, mails) : enqueue(mails);
}

async function build(b: MailBoard, boardId: string, people: Candidate[], make: (c: Candidate, to: MailTo) => BuiltMail): Promise<Built[]> {
  return Promise.all(people.map(async (c) => ({ c, mail: make(c, await mailTo(b, boardId, c)) })));
}

async function loadItem(boardId: string, itemId: string) {
  const [row] = await db
    .select({ item: items, kind: statuses.kind, label: statuses.label })
    .from(items)
    .innerJoin(statuses, eq(statuses.id, items.statusId))
    .where(and(eq(items.id, itemId), eq(items.boardId, boardId)));
  return row ?? null;
}

const targetFor = (i: typeof items.$inferSelect) => mailTarget(i.targetKind, i.targetValue);

/**
 * An item moved to a planned or done status with "Email voters" on: "It's on the roadmap" or "Your idea shipped" to
 * its voters and the voters of requests linked to it. Returns how many emails were queued.
 */
export async function notifyItemMoved(board: Board, opts: { itemId: string; mail: "shipped" | "planned"; group: string; by: string | null }) {
  const row = await loadItem(board.id, opts.itemId);
  if (!row || row.item.visibility !== "public" || row.item.archivedAt) return 0;
  const ref = `item:${row.item.id}`;
  const all = await itemPeople(board.id, [row.item.id]);
  const people = pick(all, wantsUpdates, await alreadyTold(board.id, [opts.mail], ref));
  if (!people.length) return 0;
  const b = await mailBoard(board);
  const item = { title: row.item.title, description: row.item.description, url: links.item(b, row.item.id) };
  if (opts.mail === "shipped") {
    const { rank, of } = rankOf(all);
    const built = await build(b, board.id, people, (c, to) =>
      shippedEmail(b, {
        to,
        reason: c.reason,
        item,
        since: c.at,
        rank: rank.has(c.visitorId) ? { n: rank.get(c.visitorId)!, of } : null,
        post: null,
        alsoShipped: [],
        by: opts.by,
      }),
    );
    return queue(board, "shipped", built, { group: opts.group, about: () => [ref] });
  }
  const built = await build(b, board.id, people, (c, to) =>
    plannedEmail(b, { to, reason: c.reason, item, status: { label: row.label, kind: row.kind }, target: targetFor(row.item), note: null }),
  );
  return queue(board, "planned", built, { group: opts.group, about: () => [ref] });
}

async function loadRequest(boardId: string, id: string) {
  return (await db.query.requests.findFirst({ where: and(eq(requests.id, id), eq(requests.boardId, boardId)) })) ?? null;
}

/** Accepted with "Also email them today" on: "It's on the roadmap" to the request's voters and author. */
export async function notifyAccepted(
  board: Board,
  opts: { requestId: string; itemId: string; group: string; note: { text: string; by: string | null } | null },
) {
  const [request, row] = await Promise.all([loadRequest(board.id, opts.requestId), loadItem(board.id, opts.itemId)]);
  if (!request || !row || row.item.visibility !== "public") return 0;
  const ref = `item:${row.item.id}`;
  const people = pick(
    await requestPeople(board.id, request.id, { voters: true, author: true }),
    wantsUpdates,
    await alreadyTold(board.id, ["planned", "shipped"], ref),
  );
  if (!people.length) return 0;
  const b = await mailBoard(board);
  const item = { title: row.item.title, description: row.item.description || request.description, url: links.item(b, row.item.id) };
  const built = await build(b, board.id, people, (c, to) =>
    plannedEmail(b, { to, reason: c.reason, item, status: { label: row.label, kind: row.kind }, target: targetFor(row.item), note: opts.note }),
  );
  return queue(board, "planned", built, { group: opts.group, about: () => [ref, `request:${request.id}`], requests: [request.id] });
}

/** Marked Under review: its voters and author hear the team is looking. Once per request. */
export async function notifyReview(board: Board, opts: { requestId: string; group: string }) {
  const request = await loadRequest(board.id, opts.requestId);
  if (!request) return 0;
  const ref = `request:${request.id}`;
  const people = pick(await requestPeople(board.id, request.id, { voters: true, author: true }), wantsUpdates, await alreadyTold(board.id, ["review"], ref));
  if (!people.length) return 0;
  const b = await mailBoard(board);
  const built = await build(b, board.id, people, (c, to) =>
    reviewEmail(b, { to, reason: c.reason, request: { title: request.title, url: links.request(b, request.id) } }),
  );
  return queue(board, "review", built, { group: opts.group, about: () => [ref], requests: [request.id] });
}

/** Declined: the author gets the team's reason (prototype 30: "<author> will get an email with your reason"). */
export async function notifyDeclined(board: Board, opts: { requestId: string; reason: string; by: string | null; group: string }) {
  const request = await loadRequest(board.id, opts.requestId);
  if (!request) return 0;
  const ref = `request:${request.id}`;
  const people = pick(await requestPeople(board.id, request.id, { voters: false, author: true }), wantsUpdates, await alreadyTold(board.id, ["declined"], ref));
  if (!people.length) return 0;
  const b = await mailBoard(board);
  const built = await build(b, board.id, people, (c, to) =>
    declinedEmail(b, {
      to,
      reason: c.reason,
      request: { title: request.title, url: links.request(b, request.id), created: request.createdAt },
      text: opts.reason,
      by: opts.by,
    }),
  );
  return queue(board, "declined", built, { group: opts.group, about: () => [ref], requests: [request.id] });
}

/**
 * Merged into another request: the duplicate's author, and the voters whose votes moved over (people who had voted
 * for the target too already follow it, prototype 37).
 */
export async function notifyMerged(board: Board, opts: { requestId: string; targetId: string; movedVotes: string[]; group: string }) {
  const [request, into] = await Promise.all([loadRequest(board.id, opts.requestId), loadRequest(board.id, opts.targetId)]);
  if (!request || !into) return 0;
  const people = pick(await requestPeople(board.id, request.id, { voters: false, author: true, voteIds: opts.movedVotes }), wantsUpdates);
  if (!people.length) return 0;
  const [{ n }] = await db
    .select({ n: sql<number>`count(distinct ${votes.visitorId})::int` })
    .from(votes)
    .where(and(eq(votes.requestId, into.id), eq(votes.confirmed, true)));
  const b = await mailBoard(board);
  const status = into.status === "review" ? "Under review" : "Open";
  const built = await build(b, board.id, people, (c, to) =>
    mergedEmail(b, { to, reason: c.reason, from: { title: request.title }, into: { title: into.title, url: links.request(b, into.id), status, votes: n } }),
  );
  return queue(board, "merged", built, {
    group: opts.group,
    about: () => [`request:${request.id}`, `request:${into.id}`],
    requests: [request.id, into.id],
  });
}

/** A new public reply from the team: the request's voters and author get it, with Reply-To the teammate. */
export async function notifyReply(board: Board, opts: { requestId: string; text: string; by: { name: string; email: string | null }; group: string }) {
  const request = await loadRequest(board.id, opts.requestId);
  if (!request) return 0;
  const people = pick(await requestPeople(board.id, request.id, { voters: true, author: true }), wantsUpdates);
  if (!people.length) return 0;
  const b = await mailBoard(board);
  const replyTo = opts.by.email ? `${opts.by.name.replace(/[<>"\r\n]/g, "")} <${opts.by.email}>` : null;
  const built = await build(b, board.id, people, (c, to) =>
    replyEmail(b, {
      to,
      reason: c.reason,
      request: { title: request.title, url: links.request(b, request.id) },
      reply: { text: opts.text, by: opts.by.name, at: new Date() },
      replyTo: opts.by.email,
    }),
  );
  return queue(board, "reply", built, { group: opts.group, about: () => [`request:${request.id}`], replyTo, requests: [request.id] });
}

/* ---------- the team ---------- */

/**
 * A link from an email into the admin for one board: /admin/open makes it the browser's current board (if the
 * reader is on its team) before opening `path`, so someone on several boards lands on the right one.
 */
export const adminLink = (boardId: string, path: string) => `${appUrl()}/admin/open?board=${boardId}&to=${encodeURIComponent(path)}`;

/**
 * A new request reached the team: "New request" to everyone on the board's team, from their account's address, but
 * the request's author (a teammate posting on their own board knows already). Called once, when the request is
 * posted (src/lib/server/visitors.ts, `postRequest`): with "Anyone with a verified email" it's public then, since a
 * post only counts once the visitor confirmed their email; with "Only after approval" it waits in the inbox as
 * pending, and approving it later sends nothing more. Off when the board turned off `requests.notifyTeam`.
 *
 * Queued without a delay (there's no Undo to wait for), about the request and only while it exists, so deleting it
 * stops what hasn't gone. Its links go through `adminLink`. Returns how many emails were queued.
 */
export async function notifyTeamOfRequest(board: Board, requestId: string) {
  if (!settingsWithDefaults(board.settings).requests.notifyTeam) return 0;
  const [r] = await db
    .select({
      id: requests.id,
      title: requests.title,
      description: requests.description,
      type: requests.type,
      status: requests.status,
      authorName: visitors.name,
      authorEmail: visitors.email,
    })
    .from(requests)
    .leftJoin(visitors, eq(visitors.id, requests.authorId))
    .where(and(eq(requests.id, requestId), eq(requests.boardId, board.id)));
  if (!r || (r.status !== "new" && r.status !== "pending")) return 0;
  const team = await db
    .select({ email: users.email })
    .from(members)
    .innerJoin(users, eq(users.id, members.userId))
    .where(eq(members.boardId, board.id));
  const author = r.authorEmail?.trim().toLowerCase();
  const seen = new Set<string>();
  const to = team
    .map((t) => t.email.trim())
    .filter((email) => {
      const key = email.toLowerCase();
      if (key === author || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  if (!to.length) return 0;
  const mail = newRequestEmail({
    board: board.name,
    title: r.title,
    description: r.description,
    // As the inbox shows a visitor: their name, or the start of their email.
    author: r.authorName?.trim() || r.authorEmail?.split("@")[0] || "Someone",
    type: r.type,
    pending: r.status === "pending",
    url: adminLink(board.id, `/admin/requests?request=${r.id}`),
    settingsUrl: adminLink(board.id, "/admin/settings#requests"),
  });
  return enqueueAboutRequests(
    board.id,
    [r.id],
    to.map((email) => ({ ...mail, to: email, kind: "new_request", boardId: board.id, about: [`request:${r.id}`] })),
  );
}

/* ---------- the changelog ---------- */

const NOTE_TAGS = new Set<NoteTag>(["new", "improved", "fixed"]);
const tagsOf = (tags: string[]) => tags.filter((t): t is NoteTag => NOTE_TAGS.has(t as NoteTag));
const toneOf = (art: PostArt | null): Swatch => ((art as { color?: Swatch } | null)?.color ?? "violet") as Swatch;

/** The group a post's emails share: Undo, unpublish, reschedule and edits cancel or redo them together. */
export const postGroup = (postId: string) => `post:${postId}`;

/**
 * A post goes out (now, or at its scheduled time `at`): "New changelog post" to subscribers on every post, and
 * "Your idea shipped" to voters of its linked items who weren't told yet (one email each, about their first item;
 * a voter who gets that doesn't get the post too). Weekly subscribers get it in Monday's digest.
 */
export async function notifyPost(board: Board, opts: { postId: string; subscribers: boolean; voters: boolean; delay: number; by: string | null }) {
  const post = await db.query.posts.findFirst({ where: and(eq(posts.id, opts.postId), eq(posts.boardId, board.id)) });
  if (!post) return { subscribers: 0, voters: 0 };
  const group = postGroup(post.id);
  const ref = `post:${post.id}`;
  const b = await mailBoard(board);
  const url = links.post(b, post.id);
  const linked = await db
    .select({ id: items.id, title: items.title, description: items.description, visibility: items.visibility })
    .from(postItems)
    .innerJoin(items, eq(items.id, postItems.itemId))
    .where(and(eq(postItems.postId, post.id), eq(items.boardId, board.id)));
  const pub = linked.filter((i) => i.visibility === "public");

  let shipped = 0;
  const gotShipped = new Set<string>();
  if (opts.voters && pub.length) {
    const all = await itemPeople(
      board.id,
      pub.map((i) => i.id),
    );
    const told = new Map<string, Set<string>>();
    for (const i of pub) told.set(i.id, await alreadyTold(board.id, ["shipped"], `item:${i.id}`));
    // Each person's items that are news to them, in the post's order.
    const theirs = new Map<string, string[]>();
    for (const c of all) {
      if (!c.on || told.get(c.on)?.has(c.visitorId)) continue;
      const list = theirs.get(c.visitorId) ?? [];
      if (!list.includes(c.on)) list.push(c.on);
      theirs.set(c.visitorId, list);
    }
    const already = await alreadyTold(board.id, ["shipped", "post"], ref);
    const people = pick(
      all.filter((c) => c.on && theirs.get(c.visitorId)?.[0] === c.on),
      wantsUpdates,
      already,
    );
    const ranks = new Map(pub.map((i) => [i.id, rankOf(all.filter((c) => c.on === i.id))]));
    const notes = postNotes(post.body);
    const built = await build(b, board.id, people, (c, to) => {
      const mine = (theirs.get(c.visitorId) ?? []).map((id) => pub.find((i) => i.id === id)!).filter(Boolean);
      const first = mine[0]!;
      const r = ranks.get(first.id)!;
      return shippedEmail(b, {
        to,
        reason: c.reason,
        item: { title: first.title, description: first.description, url: links.item(b, first.id) },
        since: c.at,
        rank: r.rank.has(c.visitorId) ? { n: r.rank.get(c.visitorId)!, of: r.of } : null,
        post: { url, notes },
        alsoShipped: mine.slice(1).map((i) => i.title),
        by: opts.by,
      });
    });
    for (const x of built) gotShipped.add(x.c.visitorId);
    shipped = await queue(board, "shipped", built, {
      group,
      delay: opts.delay,
      about: (c) => [ref, ...(theirs.get(c.visitorId) ?? []).map((id) => `item:${id}`)],
    });
  }

  let sent = 0;
  if (opts.subscribers) {
    const already = await alreadyTold(board.id, ["post", "shipped"], ref);
    for (const id of gotShipped) already.add(id);
    const people = pick(await subscribers(board.id, "every"), (s) => wantsChangelog(s, "every"), already);
    const counts = new Map<string, number>();
    if (pub.length) {
      const rows = await itemPeople(
        board.id,
        pub.map((i) => i.id),
      );
      for (const i of pub) counts.set(i.id, new Set(rows.filter((r) => r.on === i.id && r.verified).map((r) => r.visitorId)).size);
    }
    const data = {
      title: post.title,
      version: post.version,
      body: post.body,
      tags: tagsOf(post.tags),
      tone: toneOf(post.art),
      date: post.publishedAt ?? post.publishAt ?? new Date(),
      url,
    };
    const closes = pub.map((i) => ({ title: i.title, url: links.item(b, i.id), votes: counts.get(i.id) ?? 0 }));
    const built = await build(b, board.id, people, (c, to) => postEmail(b, { to, post: data, closes, weekly: to.preferences }));
    sent = await queue(board, "post", built, { group, delay: opts.delay, about: () => [ref] });
  }
  return { subscribers: sent, voters: shipped };
}

/* ---------- the weekly digest ---------- */

/** Boards whose digest for a week was already handled in this process (nothing to send, or sent). */
const handled = new Map<string, string>();

/**
 * Monday's digest, once per board and week: weekly subscribers get the posts published the week before. Nothing
 * published, no email. Safe to run often and from several processes: a transaction-scoped advisory lock and the
 * outbox (a digest row for that board and week) make sure it's queued once.
 */
export async function sendDigests(now = new Date()) {
  const week = digestWeek(now);
  if (!week) return 0;
  const candidates = await db
    .selectDistinct({ board: boards })
    .from(subscriptions)
    .innerJoin(boards, eq(boards.id, subscriptions.boardId))
    .where(and(eq(subscriptions.changelog, "weekly"), isNull(subscriptions.unsubscribedAt), isNull(boards.suspendedAt)));
  let queued = 0;
  for (const { board } of candidates) {
    if (handled.get(board.id) === week.key) continue;
    queued += await digestFor(board, week);
    handled.set(board.id, week.key);
  }
  return queued;
}

async function digestFor(board: Board, week: { from: Date; until: Date; key: string }) {
  const group = `digest:${board.id}:${week.key}`;
  const list = await db
    .select()
    .from(posts)
    .where(
      and(
        eq(posts.boardId, board.id),
        sql`(case when ${posts.status} = 'published' then coalesce(${posts.publishedAt}, ${posts.publishAt})
                  when ${posts.status} = 'scheduled' then ${posts.publishAt} end) >= ${week.from.toISOString()}::timestamptz`,
        sql`(case when ${posts.status} = 'published' then coalesce(${posts.publishedAt}, ${posts.publishAt})
                  when ${posts.status} = 'scheduled' then ${posts.publishAt} end) < ${week.until.toISOString()}::timestamptz`,
      ),
    );
  if (!list.length) return 0;
  const at = (p: (typeof list)[number]) => (p.status === "published" ? (p.publishedAt ?? p.publishAt)! : p.publishAt!);
  list.sort((a, b) => at(b).getTime() - at(a).getTime());

  const people = pick(await subscribers(board.id, "weekly"), (s) => wantsChangelog(s, "weekly"));
  if (!people.length) return 0;
  const b = await mailBoard(board);
  const data = list.map((p) => ({
    title: p.title,
    body: p.body,
    tags: tagsOf(p.tags),
    tone: toneOf(p.art),
    date: at(p),
    url: links.post(b, p.id),
    version: p.version,
  }));
  const until = new Date(week.until.getTime() - 1);
  const built = await build(b, board.id, people, (c, to) => digestEmail(b, { to, from: week.from, until, posts: data, every: to.preferences }));

  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${group}))`);
    const [done] = await tx.select({ id: outbox.id }).from(outbox).where(eq(outbox.group, group)).limit(1);
    if (done) return 0;
    const mails: Outgoing[] = built.map(({ c, mail }) => ({
      kind: "digest",
      to: c.email,
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
      headers: mail.headers,
      fromName: board.name,
      boardId: board.id,
      visitorId: c.visitorId,
      group,
      about: [`digest:${week.key}`],
    }));
    return enqueue(mails, tx);
  });
}
