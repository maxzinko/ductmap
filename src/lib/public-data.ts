/**
 * Read models for the public board page. Everything here is what any visitor may see: team-only and archived
 * items, hidden statuses and unpublished posts are filtered out in the query, not in the UI.
 *
 * Each function is cached per board and tagged `board:<id>`, so an admin change can refresh it with
 * `revalidateTag(\`board:${id}\`)`.
 */
import { cacheLife, cacheTag } from "next/cache";
import { and, asc, desc, eq, inArray, isNotNull, isNull, lte, notInArray, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";

const { items, statuses, areas, votes, requests, posts, postItems, visitors, users } = schema;

export type PublicStatus = {
  id: string;
  kind: "backlog" | "planned" | "progress" | "done";
  label: string;
  description: string | null;
  color: (typeof schema.statusColor.enumValues)[number];
};

export type PublicItem = {
  id: string;
  type: "feature" | "bug";
  statusId: string;
  title: string;
  description: string;
  area: string | null;
  targetKind: "none" | "soon" | "month" | "quarter";
  targetValue: string | null;
  shippedOn: string | null;
  votes: number;
  updatedAt: Date;
};

export type PublicRequest = {
  id: string;
  type: "feature" | "bug";
  title: string;
  description: string;
  status: "new" | "review" | "accepted" | "declined";
  author: string | null;
  /** The team's public reply, if any, and the teammate who wrote it. */
  reply: string | null;
  replyBy: string | null;
  /** Why it was declined, when it was. */
  declineReason: string | null;
  itemId: string | null;
  votes: number;
  createdAt: Date;
};

export type PublicPost = {
  id: string;
  title: string;
  body: string;
  version: string | null;
  tags: string[];
  /** Hero art as the composer saved it; null draws the default for its place in the list. */
  art: (typeof posts.$inferSelect)["art"];
  /** When it went (or, scheduled, goes) live. */
  publishedAt: Date;
  items: { id: string; title: string }[];
};

function scope(boardId: string) {
  cacheLife("minutes");
  cacheTag(`board:${boardId}`);
}

const confirmedVotes = (column: typeof votes.itemId | typeof votes.requestId, target: typeof items.id | typeof requests.id) =>
  sql<number>`(select count(*)::int from ${votes} where ${column} = ${target} and ${votes.confirmed})`;

/**
 * Whether the board's owner has a verified email. A cloud board stays out of search engines until they do, so a
 * throwaway sign-up can't put a page on Google under someone else's name.
 */
export async function ownerVerified(boardId: string): Promise<boolean> {
  "use cache";
  scope(boardId);
  const [row] = await db
    .select({ id: users.id })
    .from(schema.members)
    .innerJoin(users, eq(users.id, schema.members.userId))
    .where(and(eq(schema.members.boardId, boardId), eq(schema.members.role, "owner"), eq(users.emailVerified, true)))
    .limit(1);
  return !!row;
}

export async function getStatuses(boardId: string): Promise<PublicStatus[]> {
  "use cache";
  scope(boardId);
  return db
    .select({ id: statuses.id, kind: statuses.kind, label: statuses.label, description: statuses.description, color: statuses.color })
    .from(statuses)
    .where(and(eq(statuses.boardId, boardId), eq(statuses.hidden, false)))
    .orderBy(asc(statuses.position));
}

export async function getRoadmap(boardId: string): Promise<{ statuses: PublicStatus[]; items: PublicItem[] }> {
  "use cache";
  scope(boardId);
  const visible = await getStatuses(boardId);
  if (!visible.length) return { statuses: [], items: [] };
  const rows = await db
    .select({
      id: items.id,
      type: items.type,
      statusId: items.statusId,
      title: items.title,
      description: items.description,
      area: areas.name,
      targetKind: items.targetKind,
      targetValue: items.targetValue,
      shippedOn: items.shippedOn,
      votes: confirmedVotes(votes.itemId, items.id),
      updatedAt: items.updatedAt,
    })
    .from(items)
    .leftJoin(areas, eq(areas.id, items.areaId))
    .where(
      and(
        eq(items.boardId, boardId),
        eq(items.visibility, "public"),
        isNull(items.archivedAt),
        inArray(
          items.statusId,
          visible.map((s) => s.id),
        ),
      ),
    )
    .orderBy(asc(items.position));
  return { statuses: visible, items: rows };
}

export async function getRequests(boardId: string): Promise<PublicRequest[]> {
  "use cache";
  scope(boardId);
  const rows = await db
    .select({
      id: requests.id,
      type: requests.type,
      title: requests.title,
      description: requests.description,
      status: requests.status,
      reply: requests.reply,
      replyBy: users.name,
      declineReason: requests.declineReason,
      author: visitors.name,
      itemId: requests.itemId,
      votes: confirmedVotes(votes.requestId, requests.id),
      createdAt: requests.createdAt,
    })
    .from(requests)
    .leftJoin(visitors, eq(visitors.id, requests.authorId))
    .leftJoin(users, eq(users.id, requests.replyById))
    // Merged requests live on in the one they joined; pending ones wait for the owner's approval.
    .where(and(eq(requests.boardId, boardId), notInArray(requests.status, ["merged", "pending"])))
    .orderBy(desc(requests.createdAt));
  return rows as PublicRequest[]; // the filter above rules out "merged" and "pending"
}

/**
 * Published posts, newest first. A scheduled post counts as published once its time has come, so it appears without
 * a background job: within a few minutes of `publish_at` (this read is cached for minutes).
 */
export async function getChangelog(boardId: string): Promise<PublicPost[]> {
  "use cache";
  scope(boardId);
  const live = sql<Date>`coalesce(${posts.publishedAt}, ${posts.publishAt}, ${posts.createdAt})`;
  const rows = await db
    .select({ id: posts.id, title: posts.title, body: posts.body, version: posts.version, tags: posts.tags, art: posts.art, publishedAt: live })
    .from(posts)
    .where(
      and(
        eq(posts.boardId, boardId),
        or(eq(posts.status, "published"), and(eq(posts.status, "scheduled"), isNotNull(posts.publishAt), lte(posts.publishAt, sql`now()`))),
      ),
    )
    .orderBy(desc(live), desc(posts.createdAt));
  if (!rows.length) return [];
  const links = await db
    .select({ postId: postItems.postId, id: items.id, title: items.title })
    .from(postItems)
    .innerJoin(items, eq(items.id, postItems.itemId))
    .where(
      and(
        inArray(
          postItems.postId,
          rows.map((r) => r.id),
        ),
        // A post can link items the public can't see; never leak their titles.
        eq(items.visibility, "public"),
        isNull(items.archivedAt),
      ),
    )
    .orderBy(asc(items.title));
  return rows.map((r) => ({
    ...r,
    publishedAt: new Date(r.publishedAt),
    items: links.filter((l) => l.postId === r.id).map(({ id, title }) => ({ id, title })),
  }));
}
