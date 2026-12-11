import "server-only";
import { and, asc, count, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@/db";
import { targetLabel } from "@/components/admin/roadmap/model";
import { KIND_SAY } from "@/lib/view";
import { AdminError, boardSettings, publicUrl, type Board } from "../admin";
import { effective } from "../admin-changelog";
import { appUrl } from "../instance";

/**
 * What the MCP read tools return: compact JSON an assistant can act on. Ids, titles, status labels and kinds, vote
 * counts and public URLs; no visitor emails. Every query is scoped to the key's board.
 *
 * "Votes" on an item are people, as in the admin: distinct confirmed voters on the item and on every request linked
 * to it. That's who hears when it ships. On a request they're its confirmed votes.
 */

const { items, statuses, areas, requests, votes, visitors, posts, postItems, activity, users, apiKeys } = schema;

/** What each request status means, for the tools' descriptions and answers. */
export const REQUEST_MEANING = {
  pending: "Waiting for approval. Not public yet.",
  new: "Open. Public, collecting votes, waiting for a decision.",
  review: "Under review. Public, and its voters were told the team is looking.",
  accepted: "Accepted onto the roadmap, linked to an item.",
  declined: "Declined. Shown publicly as “Not for now” with the reason.",
  merged: "Merged into another request. Hidden from the public page; its votes moved.",
} as const;
export type RequestStatus = keyof typeof REQUEST_MEANING;
const REQUEST_LABEL: Record<RequestStatus, string> = {
  pending: "Waiting for approval",
  new: "Open",
  review: "Under review",
  accepted: "Accepted",
  declined: "Not for now",
  merged: "Merged",
};

const urls = (board: Board) => {
  // The page's absolute address: the board's own domain or subdomain, or this instance's APP_URL when self-hosted.
  const own = publicUrl(board);
  const base = (own.startsWith("http") ? own : appUrl()).replace(/\/$/, "");
  return {
    item: (id: string) => `${base}/?item=${id}`,
    request: (id: string) => `${base}/requests?request=${id}`,
    post: (id: string) => `${base}/changelog#entry-${id}`,
    base,
  };
};

// A visitor's name if they gave one; never any part of their email address.
const who = (name: string | null) => name?.trim() || "Someone";
const requestVotes = sql<number>`(select count(*)::int from votes where votes.request_id = requests.id and votes.confirmed)`;

/** Distinct confirmed voters per item: on the item, or on a request linked to it. */
async function itemVoters(boardId: string, itemIds?: string[]): Promise<Map<string, number>> {
  const only = itemIds ? (itemIds.length ? sql`and x.item_id in (${sql.join(itemIds.map((i) => sql`${i}::uuid`), sql`, `)})` : sql`and false`) : sql``;
  const rows = await db.execute<{ item_id: string; n: number }>(sql`
    select x.item_id, count(distinct x.visitor_id)::int as n from (
      select ${votes.itemId} as item_id, ${votes.visitorId} as visitor_id from ${votes}
       where ${votes.boardId} = ${boardId} and ${votes.confirmed} and ${votes.itemId} is not null
      union all
      select ${requests.itemId}, ${votes.visitorId} from ${votes} join ${requests} on ${requests.id} = ${votes.requestId}
       where ${votes.boardId} = ${boardId} and ${requests.boardId} = ${boardId} and ${votes.confirmed} and ${requests.itemId} is not null
    ) x where true ${only} group by x.item_id
  `);
  return new Map([...rows].map((r) => [r.item_id, r.n]));
}

async function statusRows(boardId: string) {
  return db.select().from(statuses).where(eq(statuses.boardId, boardId)).orderBy(asc(statuses.position));
}

/** History lines, as `{ at, what, by }`. An agent's lines say "API key ‘name’". */
async function history(boardId: string, on: SQL, limit = 20) {
  const rows = await db
    .select({ kind: activity.kind, data: activity.data, at: activity.createdAt, user: users.name, key: apiKeys.name })
    .from(activity)
    .leftJoin(users, eq(users.id, activity.actorId))
    .leftJoin(apiKeys, eq(apiKeys.id, activity.apiKeyId))
    .where(and(eq(activity.boardId, boardId), on))
    .orderBy(desc(activity.createdAt))
    .limit(limit);
  return rows.map((r) => {
    const d = r.data as Record<string, unknown>;
    const agent = r.key ?? (typeof d.agent === "string" ? d.agent : null);
    const detail = ["toLabel", "label", "template", "told", "voters", "status"].filter((k) => d[k] !== undefined && d[k] !== null);
    return {
      at: r.at.toISOString(),
      what: r.kind,
      by: r.user ?? (agent ? `API key ‘${agent}’` : null),
      ...(detail.length ? { details: Object.fromEntries(detail.map((k) => [k, d[k]])) } : {}),
      ...(d.undone ? { undone: true } : {}),
    };
  });
}

/* ---------- the board ---------- */

export async function getBoard(board: Board) {
  const s = boardSettings(board);
  const [sts, areaRows, itemCounts, areaCounts, requestCounts, postRows] = await Promise.all([
    statusRows(board.id),
    db.select({ id: areas.id, name: areas.name }).from(areas).where(eq(areas.boardId, board.id)).orderBy(asc(areas.position), asc(areas.name)),
    db
      .select({ statusId: items.statusId, n: count() })
      .from(items)
      .where(and(eq(items.boardId, board.id), isNull(items.archivedAt)))
      .groupBy(items.statusId),
    db
      .select({ areaId: items.areaId, n: count() })
      .from(items)
      .where(and(eq(items.boardId, board.id), isNull(items.archivedAt)))
      .groupBy(items.areaId),
    db.select({ status: requests.status, n: count() }).from(requests).where(eq(requests.boardId, board.id)).groupBy(requests.status),
    db.select({ status: posts.status, publishAt: posts.publishAt, publishedAt: posts.publishedAt }).from(posts).where(eq(posts.boardId, board.id)),
  ]);
  const n = <K extends string>(rows: { n: number }[], key: (r: never) => K | null, k: K) => rows.find((r) => key(r as never) === k)?.n ?? 0;
  const postCounts = { draft: 0, scheduled: 0, published: 0 };
  for (const p of postRows) postCounts[effective(p).status]++;
  const u = urls(board);
  return {
    board: { name: board.name, tagline: board.tagline, publicUrl: u.base, sections: s.sections, showVotes: s.showVotes },
    statuses: sts.map((st) => ({
      id: st.id,
      label: st.label,
      kind: st.kind,
      meaning: st.description?.trim() || KIND_SAY[st.kind],
      hidden: st.hidden,
      items: n(itemCounts, (r: { statusId: string }) => r.statusId, st.id),
    })),
    areas: areaRows.map((a) => ({ ...a, items: n(areaCounts, (r: { areaId: string | null }) => r.areaId, a.id) })),
    requests: Object.fromEntries(
      (Object.keys(REQUEST_MEANING) as RequestStatus[]).map((k) => [k, n(requestCounts, (r: { status: string }) => r.status, k)]),
    ) as Record<RequestStatus, number>,
    requestStatuses: REQUEST_MEANING,
    posts: postCounts,
    declineTemplates: s.requests.declineTemplates.map((t) => t.name),
  };
}

/* ---------- roadmap items ---------- */

type ItemFilter = { statusId?: string; areaId?: string; type?: "feature" | "bug"; archived?: boolean; limit: number; offset: number };

function itemJson(
  i: typeof items.$inferSelect,
  st: Map<string, typeof statuses.$inferSelect>,
  areaName: Map<string, string>,
  voters: Map<string, number>,
  u: ReturnType<typeof urls>,
) {
  const status = st.get(i.statusId);
  return {
    id: i.id,
    title: i.title,
    type: i.type,
    status: status?.label ?? null,
    statusKind: status?.kind ?? null,
    statusId: i.statusId,
    area: i.areaId ? (areaName.get(i.areaId) ?? null) : null,
    target: i.targetKind === "none" ? null : targetLabel({ kind: i.targetKind, value: i.targetValue }, true),
    votes: voters.get(i.id) ?? 0,
    visibility: i.visibility,
    ...(i.shippedOn ? { shippedOn: i.shippedOn } : {}),
    ...(i.archivedAt ? { archived: true } : {}),
    url: i.visibility === "public" && !i.archivedAt && !status?.hidden ? u.item(i.id) : null,
  };
}

export async function listItems(board: Board, f: ItemFilter) {
  const where = and(
    eq(items.boardId, board.id),
    f.archived ? sql`${items.archivedAt} is not null` : isNull(items.archivedAt),
    f.statusId ? eq(items.statusId, f.statusId) : undefined,
    f.areaId ? eq(items.areaId, f.areaId) : undefined,
    f.type ? eq(items.type, f.type) : undefined,
  );
  const [sts, areaRows, rows, [{ total }]] = await Promise.all([
    statusRows(board.id),
    db.select({ id: areas.id, name: areas.name }).from(areas).where(eq(areas.boardId, board.id)),
    db
      .select({ item: items })
      .from(items)
      .innerJoin(statuses, eq(statuses.id, items.statusId))
      .where(where)
      .orderBy(asc(statuses.position), asc(items.position), asc(items.createdAt))
      .limit(f.limit)
      .offset(f.offset),
    db.select({ total: count() }).from(items).where(where),
  ]);
  const voters = await itemVoters(
    board.id,
    rows.map((r) => r.item.id),
  );
  const st = new Map(sts.map((s) => [s.id, s]));
  const an = new Map(areaRows.map((a) => [a.id, a.name]));
  const u = urls(board);
  return { total, items: rows.map((r) => itemJson(r.item, st, an, voters, u)) };
}

export async function getItem(board: Board, id: string) {
  const item = await db.query.items.findFirst({ where: and(eq(items.boardId, board.id), eq(items.id, id)) });
  if (!item) throw new AdminError("There’s no item with that id on this board. Use list_items or search to find it.");
  const [sts, areaRows, voters, linked, postRows, lines] = await Promise.all([
    statusRows(board.id),
    db.select({ id: areas.id, name: areas.name }).from(areas).where(eq(areas.boardId, board.id)),
    itemVoters(board.id, [item.id]),
    db
      .select({ id: requests.id, title: requests.title, status: requests.status, votes: requestVotes })
      .from(requests)
      .where(and(eq(requests.boardId, board.id), eq(requests.itemId, item.id))),
    db
      .select({ id: posts.id, title: posts.title, status: posts.status, publishAt: posts.publishAt, publishedAt: posts.publishedAt })
      .from(postItems)
      .innerJoin(posts, eq(posts.id, postItems.postId))
      .where(and(eq(posts.boardId, board.id), eq(postItems.itemId, item.id))),
    history(board.id, eq(activity.itemId, item.id)),
  ]);
  const u = urls(board);
  return {
    ...itemJson(
      item,
      new Map(sts.map((s) => [s.id, s])),
      new Map(areaRows.map((a) => [a.id, a.name])),
      voters,
      u,
    ),
    description: item.description,
    createdAt: item.createdAt.toISOString(),
    linkedRequests: linked.map((r) => ({ ...r, status: REQUEST_LABEL[r.status] })),
    posts: postRows.map((p) => ({ id: p.id, title: p.title, status: effective(p).status })),
    history: lines,
  };
}

/* ---------- requests ---------- */

export type RequestFilter = { status: RequestStatus | "open" | "all"; sort: "votes" | "newest"; limit: number; offset: number };

export async function listRequests(board: Board, f: RequestFilter) {
  const statusWhere =
    f.status === "all" ? undefined : f.status === "open" ? inArray(requests.status, ["pending", "new", "review"]) : eq(requests.status, f.status);
  const where = and(eq(requests.boardId, board.id), statusWhere);
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        id: requests.id,
        title: requests.title,
        type: requests.type,
        status: requests.status,
        votes: requestVotes,
        authorName: visitors.name,
        authorEmail: visitors.email,
        createdAt: requests.createdAt,
        itemId: requests.itemId,
        mergedIntoId: requests.mergedIntoId,
      })
      .from(requests)
      .leftJoin(visitors, eq(visitors.id, requests.authorId))
      .where(where)
      .orderBy(...(f.sort === "votes" ? [desc(requestVotes), desc(requests.createdAt)] : [desc(requests.createdAt)]))
      .limit(f.limit)
      .offset(f.offset),
    db.select({ total: count() }).from(requests).where(where),
  ]);
  const u = urls(board);
  return {
    total,
    requests: rows.map((r) => requestJson(r, u)),
  };
}

function requestJson(
  r: { id: string; title: string; type: "feature" | "bug"; status: RequestStatus; votes: number; authorName: string | null; authorEmail: string | null; createdAt: Date; itemId: string | null; mergedIntoId: string | null },
  u: ReturnType<typeof urls>,
) {
  return {
    id: r.id,
    title: r.title,
    type: r.type,
    status: r.status,
    statusLabel: REQUEST_LABEL[r.status],
    votes: r.votes,
    author: who(r.authorName),
    createdAt: r.createdAt.toISOString(),
    ...(r.itemId ? { itemId: r.itemId } : {}),
    ...(r.mergedIntoId ? { mergedIntoId: r.mergedIntoId } : {}),
    url: r.status === "pending" || r.status === "merged" ? null : u.request(r.id),
  };
}

export async function getRequest(board: Board, id: string) {
  const [r] = await db
    .select({
      id: requests.id,
      title: requests.title,
      description: requests.description,
      type: requests.type,
      status: requests.status,
      votes: requestVotes,
      authorName: visitors.name,
      authorEmail: visitors.email,
      createdAt: requests.createdAt,
      itemId: requests.itemId,
      mergedIntoId: requests.mergedIntoId,
      declineReason: requests.declineReason,
      reply: requests.reply,
      replyAt: requests.replyAt,
      replyBy: users.name,
    })
    .from(requests)
    .leftJoin(visitors, eq(visitors.id, requests.authorId))
    .leftJoin(users, eq(users.id, requests.replyById))
    .where(and(eq(requests.boardId, board.id), eq(requests.id, id)));
  if (!r) throw new AdminError("There’s no request with that id on this board. Use list_requests or search to find it.");
  const [item, into, lines] = await Promise.all([
    r.itemId
      ? db
          .select({ id: items.id, title: items.title, status: statuses.label, statusKind: statuses.kind })
          .from(items)
          .innerJoin(statuses, eq(statuses.id, items.statusId))
          .where(and(eq(items.boardId, board.id), eq(items.id, r.itemId)))
          .then((x) => x[0] ?? null)
      : null,
    r.mergedIntoId
      ? db
          .select({ id: requests.id, title: requests.title, status: requests.status })
          .from(requests)
          .where(and(eq(requests.boardId, board.id), eq(requests.id, r.mergedIntoId)))
          .then((x) => x[0] ?? null)
      : null,
    history(board.id, eq(activity.requestId, r.id)),
  ]);
  const u = urls(board);
  return {
    ...requestJson(r, u),
    meaning: REQUEST_MEANING[r.status],
    description: r.description,
    reply: r.reply ? { text: r.reply, by: r.replyBy ?? board.name, at: r.replyAt?.toISOString() ?? null } : null,
    declineReason: r.declineReason,
    item,
    mergedInto: into,
    history: lines,
  };
}

/* ---------- changelog ---------- */

export async function listPosts(board: Board, f: { status?: "draft" | "scheduled" | "published"; limit: number }) {
  const rows = await db.select().from(posts).where(eq(posts.boardId, board.id)).orderBy(desc(posts.updatedAt));
  const now = new Date();
  const list = rows.map((p) => ({ p, eff: effective(p, now) })).filter((x) => !f.status || x.eff.status === f.status).slice(0, f.limit);
  const links = list.length
    ? await db
        .select({ postId: postItems.postId, id: items.id, title: items.title })
        .from(postItems)
        .innerJoin(items, eq(items.id, postItems.itemId))
        .where(
          and(
            eq(items.boardId, board.id),
            inArray(
              postItems.postId,
              list.map((x) => x.p.id),
            ),
          ),
        )
    : [];
  const u = urls(board);
  return {
    posts: list.map(({ p, eff }) => ({
      id: p.id,
      title: p.title,
      status: eff.status,
      version: p.version,
      tags: p.tags,
      ...(eff.at ? { [eff.status === "scheduled" ? "publishAt" : "publishedAt"]: eff.at.toISOString() } : {}),
      items: links.filter((l) => l.postId === p.id).map(({ id, title }) => ({ id, title })),
      updatedAt: p.updatedAt.toISOString(),
      url: eff.status === "published" ? u.post(p.id) : null,
    })),
  };
}

export async function getPost(board: Board, id: string) {
  const post = await db.query.posts.findFirst({ where: and(eq(posts.boardId, board.id), eq(posts.id, id)) });
  if (!post) throw new AdminError("There’s no post with that id on this board. Use list_posts to find it.");
  const [links, lines] = await Promise.all([
    db
      .select({ id: items.id, title: items.title })
      .from(postItems)
      .innerJoin(items, eq(items.id, postItems.itemId))
      .where(and(eq(items.boardId, board.id), eq(postItems.postId, post.id))),
    history(board.id, eq(activity.postId, post.id)),
  ]);
  const eff = effective(post);
  return {
    id: post.id,
    title: post.title,
    status: eff.status,
    version: post.version,
    tags: post.tags,
    body: post.body,
    ...(eff.at ? { [eff.status === "scheduled" ? "publishAt" : "publishedAt"]: eff.at.toISOString() } : {}),
    items: links,
    url: eff.status === "published" ? urls(board).post(post.id) : null,
    history: lines,
  };
}

/* ---------- search ---------- */

/** Titles (and descriptions) of items and requests containing `query`, case-insensitive. */
export async function search(board: Board, query: string, limit: number) {
  const like = `%${query.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const [itemRows, requestRows, sts] = await Promise.all([
    db
      .select({ item: items })
      .from(items)
      .where(and(eq(items.boardId, board.id), or(ilike(items.title, like), ilike(items.description, like))))
      .orderBy(sql`${ilike(items.title, like)} desc`, desc(items.updatedAt))
      .limit(limit),
    db
      .select({
        id: requests.id,
        title: requests.title,
        type: requests.type,
        status: requests.status,
        votes: requestVotes,
        authorName: visitors.name,
        authorEmail: visitors.email,
        createdAt: requests.createdAt,
        itemId: requests.itemId,
        mergedIntoId: requests.mergedIntoId,
      })
      .from(requests)
      .leftJoin(visitors, eq(visitors.id, requests.authorId))
      .where(and(eq(requests.boardId, board.id), or(ilike(requests.title, like), ilike(requests.description, like))))
      .orderBy(sql`${ilike(requests.title, like)} desc`, desc(requests.createdAt))
      .limit(limit),
    statusRows(board.id),
  ]);
  const areaRows = await db.select({ id: areas.id, name: areas.name }).from(areas).where(eq(areas.boardId, board.id));
  const voters = await itemVoters(
    board.id,
    itemRows.map((r) => r.item.id),
  );
  const u = urls(board);
  const st = new Map(sts.map((s) => [s.id, s]));
  const an = new Map(areaRows.map((a) => [a.id, a.name]));
  return {
    items: itemRows.map((r) => itemJson(r.item, st, an, voters, u)),
    requests: requestRows.map((r) => requestJson(r, u)),
  };
}

