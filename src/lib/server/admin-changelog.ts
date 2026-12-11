import "server-only";
import { and, asc, count, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { MailBoard } from "@/lib/emails/visitor";
import { artFromStored, defaultArt, fallbackPlaces, isTone, randomSeed, sinceOrder, type ArtState, type ShippedItem } from "@/lib/changelog-draft";
import type { NoteTag } from "@/lib/post-body";
import { RELEASE_TONES, type StatusView, type Tone } from "@/lib/view";
import { boardSettings, publicUrl, type Board } from "./admin";
import { appUrl, extras } from "./instance";
import { mailBoard } from "./notify";

/**
 * Reads for the admin's Changelog screen and post composer (prototype 33). Not cached: the team always sees the
 * current state. Every query is scoped to the board.
 *
 * A scheduled post whose time has passed counts as published everywhere (`effective`), the same way the public
 * page shows it, so nothing needs a background job to flip it.
 */

const { posts, postItems, items, statuses, votes, subscriptions, users } = schema;

export type PostStatus = "draft" | "scheduled" | "published";

type PostRow = typeof posts.$inferSelect;

/** The status a post shows as, and the moment it went (or goes) live. */
export function effective(p: Pick<PostRow, "status" | "publishAt" | "publishedAt">, now = new Date()): { status: PostStatus; at: Date | null } {
  if (p.status === "scheduled" && p.publishAt && p.publishAt <= now) return { status: "published", at: p.publishAt };
  if (p.status === "published") return { status: "published", at: p.publishedAt ?? p.publishAt };
  if (p.status === "scheduled") return { status: "scheduled", at: p.publishAt };
  return { status: "draft", at: null };
}

export type AdminPost = {
  id: string;
  title: string;
  status: PostStatus;
  version: string | null;
  tags: NoteTag[];
  art: ArtState;
  /** Published: when it went live. Scheduled: when it goes. ISO. */
  date: string | null;
  edited: string;
  editedBy: string | null;
  items: string[];
  /** Confirmed voters of its linked items (a scheduled post's email count). */
  voters: number;
  publicHref: string;
};

export type NudgeItem = { id: string; title: string; tone: Tone; votes: number };

export type ListData = {
  posts: AdminPost[];
  subscribers: number;
  publicHost: string;
  nudge: { items: NudgeItem[]; last: { title: string; date: string } | null; voters: number } | null;
  boardId: string;
  today: string;
};

const TAGS: NoteTag[] = ["new", "improved", "fixed"];

/** Where the board's changelog lives, for display ("roadmap.harbor.app/changelog") and links. */
export function publicChangelog(board: Board) {
  const base = publicUrl(board);
  const host = base.startsWith("http") ? base.replace(/^https?:\/\//, "") : new URL(appUrl()).host;
  const href = base === "/" ? "/changelog" : `${base}/changelog`;
  return { host: `${host}/changelog`, href };
}

export async function subscriberCount(boardId: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(subscriptions)
    .where(and(eq(subscriptions.boardId, boardId), ne(subscriptions.changelog, "never"), isNull(subscriptions.unsubscribedAt)));
  return row?.n ?? 0;
}

/** Confirmed voters of some items, counted once per person. */
export async function voterCount(boardId: string, itemIds: string[]): Promise<number> {
  if (!itemIds.length) return 0;
  const [row] = await db
    .select({ n: sql<number>`count(distinct ${votes.visitorId})::int` })
    .from(votes)
    .where(and(eq(votes.boardId, boardId), inArray(votes.itemId, itemIds), eq(votes.confirmed, true)));
  return row?.n ?? 0;
}

async function allPosts(boardId: string) {
  const rows = await db
    .select({ post: posts, author: users.name })
    .from(posts)
    .leftJoin(users, eq(users.id, posts.authorId))
    .where(eq(posts.boardId, boardId))
    .orderBy(desc(posts.updatedAt));
  const links = rows.length
    ? await db
        .select({ postId: postItems.postId, itemId: postItems.itemId })
        .from(postItems)
        .where(
          inArray(
            postItems.postId,
            rows.map((r) => r.post.id),
          ),
        )
    : [];
  const now = new Date();
  const withState = rows.map((r) => ({ ...r, eff: effective(r.post, now), items: links.filter((l) => l.postId === r.post.id).map((l) => l.itemId) }));
  // Posts without art look the way the public page draws them (see fallbackPlaces).
  const published = withState.filter((r) => r.eff.status === "published").sort((a, b) => +(b.eff.at ?? 0) - +(a.eff.at ?? 0) || +b.post.createdAt - +a.post.createdAt);
  const place = fallbackPlaces(published.map((r) => ({ id: r.post.id, art: r.post.art })));
  return { rows: withState, published, place };
}

/** Confirmed votes per item. */
async function itemVotes(boardId: string): Promise<Map<string, number>> {
  const rows = await db
    .select({ itemId: votes.itemId, n: count() })
    .from(votes)
    .where(and(eq(votes.boardId, boardId), eq(votes.confirmed, true), sql`${votes.itemId} is not null`))
    .groupBy(votes.itemId);
  return new Map(rows.map((r) => [r.itemId!, r.n]));
}

const doneStatus = async (boardId: string) => db.query.statuses.findFirst({ where: and(eq(statuses.boardId, boardId), eq(statuses.kind, "done")) });

/**
 * Shipped items a post can link: public, not archived, in the done-kind status. Plus anything `extra` (items a post
 * already links that have moved since), so they can still be unlinked.
 */
async function shipped(boardId: string, extra: string[] = []): Promise<ShippedItem[]> {
  const done = await doneStatus(boardId);
  const rows = await db
    .select({ id: items.id, title: items.title, type: items.type, description: items.description, shippedOn: items.shippedOn, statusId: items.statusId, tone: statuses.color })
    .from(items)
    .innerJoin(statuses, eq(statuses.id, items.statusId))
    .where(
      and(
        eq(items.boardId, boardId),
        isNull(items.archivedAt),
        extra.length
          ? sql`((${items.statusId} = ${done?.id ?? null} and ${items.visibility} = 'public') or ${inArray(items.id, extra)})`
          : and(eq(items.statusId, done?.id ?? sql`null`), eq(items.visibility, "public")),
      ),
    )
    .orderBy(sql`${items.shippedOn} desc nulls last`, asc(items.title));
  const counts = await itemVotes(boardId);
  // The newest published or scheduled post that already tells people about each item.
  const linked = await db
    .select({ itemId: postItems.itemId, id: posts.id, title: posts.title, status: posts.status, at: sql<Date>`coalesce(${posts.publishedAt}, ${posts.publishAt})` })
    .from(postItems)
    .innerJoin(posts, eq(posts.id, postItems.postId))
    .where(and(eq(posts.boardId, boardId), inArray(posts.status, ["published", "scheduled"])))
    .orderBy(sql`coalesce(${posts.publishedAt}, ${posts.publishAt}) desc`);
  return rows
    .map((r) => {
      const inPost = linked.find((l) => l.itemId === r.id);
      return {
        id: r.id,
        title: r.title,
        type: r.type,
        description: r.description,
        shippedOn: r.shippedOn,
        votes: counts.get(r.id) ?? 0,
        tone: r.tone,
        statusId: r.statusId,
        inPost: inPost ? { id: inPost.id, title: inPost.title } : null,
      };
    })
    .sort((a, b) => (b.shippedOn ?? "").localeCompare(a.shippedOn ?? "") || b.votes - a.votes);
}

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
const day = (d: Date) => d.toISOString().slice(0, 10);

function toAdminPost(r: Awaited<ReturnType<typeof allPosts>>["rows"][number], place: Map<string, number>, voters: number, base: string): AdminPost {
  const k = place.get(r.post.id) ?? 0;
  return {
    id: r.post.id,
    title: r.post.title,
    status: r.eff.status,
    version: r.post.version,
    tags: TAGS.filter((t) => r.post.tags.includes(t)),
    art: artFromStored(r.post.art, { color: RELEASE_TONES[k % RELEASE_TONES.length], seed: k % 6 }),
    date: iso(r.eff.at),
    edited: r.post.updatedAt.toISOString(),
    editedBy: r.author?.split(" ")[0] ?? null,
    items: r.items,
    voters,
    publicHref: `${base}#entry-${r.post.id}`,
  };
}

/** Everything the list (drafts, scheduled, published, the "shipped since your last post" nudge) shows. */
export async function changelogList(board: Board): Promise<ListData> {
  const [{ rows, published, place }, subscribers, ship] = await Promise.all([allPosts(board.id), subscriberCount(board.id), shipped(board.id)]);
  const pub = publicChangelog(board);
  const scheduledVoters = new Map(
    await Promise.all(rows.filter((r) => r.eff.status === "scheduled").map(async (r) => [r.post.id, await voterCount(board.id, r.items)] as const)),
  );
  const list = rows.map((r) => toAdminPost(r, place, scheduledVoters.get(r.post.id) ?? 0, pub.href));

  // Shipped after the last published post, and in no post yet (drafts included: someone is already on it).
  const last = published[0];
  const lastDay = last?.eff.at ? day(last.eff.at) : "";
  const inAnyPost = new Set(rows.flatMap((r) => r.items));
  const since = sinceOrder(ship.filter((i) => i.shippedOn && i.shippedOn > lastDay && !inAnyPost.has(i.id)));
  return {
    posts: list,
    subscribers,
    publicHost: pub.host,
    nudge: since.length
      ? {
          items: since.map(({ id, title, tone, votes }) => ({ id, title, tone, votes })),
          last: last ? { title: last.post.title, date: day(last.eff.at!) } : null,
          voters: await voterCount(
            board.id,
            since.map((i) => i.id),
          ),
        }
      : null,
    boardId: board.id,
    today: day(new Date()),
  };
}

export type ComposerPost = {
  id: string;
  status: PostStatus;
  title: string;
  body: string;
  version: string;
  tags: NoteTag[];
  art: ArtState;
  items: string[];
  /** Scheduled: when it goes out. Published: when it went out. ISO. */
  date: string | null;
  edited: string;
};

export type ComposerData = {
  boardId: string;
  product: { name: string; logoUrl: string | null };
  /** The board as its emails show it, for the real email preview. */
  mail: MailBoard;
  publicHost: string;
  publicHref: string;
  items: ShippedItem[];
  statuses: StatusView[];
  lastPublished: { id: string; title: string; date: string } | null;
  versions: string[];
  subscribers: number;
  ai: boolean;
  /** A new post's art (the board's default, a colour the last posts didn't use). */
  newArt: ArtState;
  today: string;
  post: ComposerPost | null;
};

/** What the composer needs, for a new post (`postId` null) or an existing one. Null when the post isn't on this board. */
export async function composerData(board: Board, postId: string | null): Promise<ComposerData | null> {
  const [{ rows, published, place }, subscribers, ex, visible] = await Promise.all([
    allPosts(board.id),
    subscriberCount(board.id),
    extras(),
    db.select().from(statuses).where(eq(statuses.boardId, board.id)).orderBy(asc(statuses.position)),
  ]);
  const own = postId ? rows.find((r) => r.post.id === postId) : null;
  if (postId && !own) return null;
  const pub = publicChangelog(board);
  const ship = await shipped(board.id, own?.items ?? []);

  const done = visible.find((s) => s.kind === "done");
  const used = published.slice(0, 2).map((r) => toAdminPost(r, place, 0, "").art.color);
  const fresh = RELEASE_TONES.filter((c) => !used.includes(c))[1] ?? "blue";
  const last = published.find((r) => r.post.id !== postId) ?? null;

  let post: ComposerPost | null = null;
  if (own) {
    const a = toAdminPost(own, place, 0, pub.href);
    post = {
      id: a.id,
      status: a.status,
      title: own.post.title,
      body: own.post.body,
      version: own.post.version ?? "",
      tags: a.tags,
      art: a.art,
      items: own.items,
      date: a.date,
      edited: a.edited,
    };
  }

  return {
    boardId: board.id,
    product: { name: board.name, logoUrl: board.logoUrl },
    mail: await mailBoard(board),
    publicHost: pub.host,
    publicHref: pub.href,
    items: ship,
    statuses: visible
      .filter((s) => !s.hidden)
      .map((s) => ({ id: s.id, kind: s.kind, label: s.label, description: s.description ?? "", tone: s.color })),
    lastPublished: last?.eff.at ? { id: last.post.id, title: last.post.title, date: day(last.eff.at) } : null,
    versions: rows.map((r) => r.post.version).filter((v): v is string => !!v),
    subscribers,
    ai: !!ex.gemini,
    newArt: defaultArt(boardSettings(board).changelog.defaultArt, fresh, isTone(done?.color) ? done.color : "green", randomSeed()),
    today: day(new Date()),
    post,
  };
}
