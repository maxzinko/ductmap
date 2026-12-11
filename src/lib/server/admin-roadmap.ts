import "server-only";
import { and, asc, desc, eq, isNotNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { ActivityLine, AdminItem, ItemPost, LinkedRequest, RoadmapData } from "@/components/admin/roadmap/model";
import { isoDay } from "@/lib/format";
import { publicUrl, type AdminScope } from "./admin";
import { mailBoard } from "./notify";

/**
 * Reads for the admin roadmap (prototype 32). Not cached: the team always sees the board as it is right now, and a
 * server action's re-render brings the change straight back.
 *
 * "Votes" on an item here are people: distinct confirmed voters on the item and on every request linked to it
 * (requests.itemId). That's who a status email reaches, so the number on the card, in the editor and in "N voters
 * get an email" is the same.
 */

const { items, statuses, areas, requests, votes, visitors, posts, postItems, activity, users, apiKeys } = schema;

/** How many history lines each item carries to the editor. */
const HISTORY = 30;

/** Every confirmed voter for every item of a board: on the item, or on a request linked to it. One row per person. */
async function voterRows(boardId: string) {
  return db.execute<{ item_id: string; n: number; names: { name: string; since: string }[] | null }>(sql`
    with v as (
      select ${votes.itemId} as item_id, ${votes.visitorId} as visitor_id, ${votes.createdAt} as at
        from ${votes} where ${votes.boardId} = ${boardId} and ${votes.confirmed} and ${votes.itemId} is not null
      union all
      select ${requests.itemId}, ${votes.visitorId}, ${votes.createdAt}
        from ${votes} join ${requests} on ${requests.id} = ${votes.requestId}
        where ${votes.boardId} = ${boardId} and ${votes.confirmed} and ${requests.itemId} is not null
    ), firsts as (
      select item_id, visitor_id, min(at) as at from v group by item_id, visitor_id
    ), ranked as (
      select f.item_id, f.at, coalesce(nullif(${visitors.name}, ''), split_part(${visitors.email}, '@', 1)) as name,
             row_number() over (partition by f.item_id order by f.at, f.visitor_id) as k,
             count(*) over (partition by f.item_id) as n
        from firsts f join ${visitors} on ${visitors.id} = f.visitor_id
    )
    select item_id, max(n)::int as n,
           json_agg(json_build_object('name', name, 'since', to_char(at at time zone 'UTC', 'YYYY-MM-DD')) order by k) filter (where k <= 4) as names
      from ranked group by item_id
  `);
}

/** Everything the roadmap screen shows, for the signed-in user's board. */
export async function roadmapData(scope: AdminScope): Promise<RoadmapData> {
  const boardId = scope.board.id;
  const [statusRows, areaRows, itemRows, voters, direct, linkRows, postRows, historyRows] = await Promise.all([
    db.select().from(statuses).where(eq(statuses.boardId, boardId)).orderBy(asc(statuses.position)),
    db.select({ id: areas.id, name: areas.name }).from(areas).where(eq(areas.boardId, boardId)).orderBy(asc(areas.position), asc(areas.name)),
    db.select().from(items).where(eq(items.boardId, boardId)).orderBy(asc(items.position), asc(items.createdAt)),
    voterRows(boardId),
    db
      .select({ itemId: votes.itemId, n: sql<number>`count(*)::int` })
      .from(votes)
      .where(and(eq(votes.boardId, boardId), eq(votes.confirmed, true), isNotNull(votes.itemId)))
      .groupBy(votes.itemId),
    db
      .select({
        id: requests.id,
        itemId: requests.itemId,
        title: requests.title,
        status: requests.status,
        author: sql<string | null>`coalesce(nullif(${visitors.name}, ''), split_part(${visitors.email}, '@', 1))`,
        votes: sql<number>`(select count(*)::int from ${votes} where ${votes.requestId} = ${requests.id} and ${votes.confirmed})`,
      })
      .from(requests)
      .leftJoin(visitors, eq(visitors.id, requests.authorId))
      .where(and(eq(requests.boardId, boardId), isNotNull(requests.itemId))),
    db
      .select({ itemId: postItems.itemId, id: posts.id, title: posts.title, version: posts.version, status: posts.status, publishedAt: posts.publishedAt, publishAt: posts.publishAt })
      .from(postItems)
      .innerJoin(posts, eq(posts.id, postItems.postId))
      .where(eq(posts.boardId, boardId))
      .orderBy(desc(posts.createdAt)),
    // An agent's lines name its API key (the key's current name, else the one it had then).
    db.execute<{ id: string; item_id: string; kind: string; data: Record<string, unknown>; at: string; actor: string | null; image: string | null; agent: boolean }>(sql`
      select * from (
        select ${activity.id} as id, ${activity.itemId} as item_id, ${activity.kind} as kind, ${activity.data} as data,
               ${activity.createdAt} as at, coalesce(${users.name}, ${apiKeys.name}, ${activity.data}->>'agent') as actor, ${users.image} as image,
               (${activity.actorId} is null and (${activity.apiKeyId} is not null or ${activity.data}->>'agent' is not null)) as agent,
               row_number() over (partition by ${activity.itemId} order by ${activity.createdAt} desc, ${activity.id}) as k
          from ${activity} left join ${users} on ${users.id} = ${activity.actorId} left join ${apiKeys} on ${apiKeys.id} = ${activity.apiKeyId}
         where ${activity.boardId} = ${boardId} and ${activity.itemId} is not null
      ) h where k <= ${HISTORY} order by at desc
    `),
  ]);

  const voterMap = new Map(voters.map((r) => [r.item_id, r]));
  const directMap = new Map(direct.map((r) => [r.itemId, r.n]));
  const group = <T,>(rows: T[], key: (r: T) => string | null) => {
    const m = new Map<string, T[]>();
    for (const r of rows) {
      const k = key(r);
      if (!k) continue;
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(r);
    }
    return m;
  };
  const links = group([...linkRows].sort((a, b) => b.votes - a.votes), (r) => r.itemId);
  const postsOf = group(postRows, (r) => r.itemId);
  const history = group([...historyRows], (r) => r.item_id);

  const adminItems: AdminItem[] = itemRows.map((i) => ({
    id: i.id,
    type: i.type,
    statusId: i.statusId,
    areaId: i.areaId,
    title: i.title,
    description: i.description,
    targetKind: i.targetKind,
    targetValue: i.targetValue,
    visibility: i.visibility,
    position: i.position,
    shippedOn: i.shippedOn,
    archived: !!i.archivedAt,
    updatedAt: i.updatedAt.toISOString(),
    votes: voterMap.get(i.id)?.n ?? 0,
    direct: directMap.get(i.id) ?? 0,
    voters: voterMap.get(i.id)?.names ?? [],
    links: (links.get(i.id) ?? []).map(({ id, title, status, author, votes }): LinkedRequest => ({ id, title, status, author, votes })),
    posts: (postsOf.get(i.id) ?? []).map(
      (p): ItemPost => ({ id: p.id, title: p.title, version: p.version, status: p.status, date: p.publishedAt ? isoDay(p.publishedAt) : p.publishAt ? isoDay(p.publishAt) : null }),
    ),
    activity: (history.get(i.id) ?? []).map(
      (h): ActivityLine => ({ id: h.id, kind: h.kind, data: h.data ?? {}, at: new Date(h.at).toISOString(), actor: h.actor, actorImage: h.image, agent: !!h.agent }),
    ),
  }));

  const url = publicUrl(scope.board);
  const host = url === "/" ? new URL(process.env.APP_URL || "http://localhost").host : new URL(url).host;

  return {
    board: { name: scope.board.name, host, tones: statusRows.map((s) => s.color), logoUrl: scope.board.logoUrl, mail: await mailBoard(scope.board) },
    me: { name: scope.user.name },
    today: isoDay(new Date()),
    statuses: statusRows.map((s) => ({ id: s.id, kind: s.kind, label: s.label, tone: s.color, hidden: s.hidden })),
    areas: areaRows,
    items: adminItems,
  };
}

/** Distinct confirmed voters on one item and its linked requests (the number a status email goes to). */
export async function voterCount(boardId: string, itemId: string): Promise<number> {
  const [row] = await db.execute<{ n: number }>(sql`
    select count(distinct visitor_id)::int as n from (
      select ${votes.visitorId} as visitor_id from ${votes}
       where ${votes.boardId} = ${boardId} and ${votes.confirmed} and ${votes.itemId} = ${itemId}
      union all
      select ${votes.visitorId} from ${votes} join ${requests} on ${requests.id} = ${votes.requestId}
       where ${votes.boardId} = ${boardId} and ${votes.confirmed} and ${requests.itemId} = ${itemId}
    ) v
  `);
  return row?.n ?? 0;
}

/** Ids of a board's items in one status, in order (archived ones stay out of the order). */
export async function columnIds(boardId: string, statusId: string, tx: Pick<typeof db, "select"> = db): Promise<string[]> {
  const rows = await tx
    .select({ id: items.id })
    .from(items)
    .where(and(eq(items.boardId, boardId), eq(items.statusId, statusId), sql`${items.archivedAt} is null`))
    .orderBy(asc(items.position), asc(items.createdAt));
  return rows.map((r) => r.id);
}

