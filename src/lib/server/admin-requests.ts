import "server-only";
import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { TriageData, TriageItem, TriageRequest } from "@/components/admin/requests/types";
import { isoDay, longDate, relative, shortDate } from "@/lib/format";
import { likelyDuplicate, matcher, type Doc } from "@/lib/similar";
import { KIND_SAY, type StatusView } from "@/lib/view";
import { boardSettings, publicUrl, type AdminScope } from "./admin";

const { requests, items, statuses, votes, visitors, users } = schema;

/** A visitor as the team sees them: their name, or the start of their email. */
const who = (name: string | null, email: string | null) => name?.trim() || email?.split("@")[0] || "Someone";

// Confirmed votes on each row. Spelled out with table names: in a query without joins, Drizzle leaves columns
// unqualified, and a bare "id" inside the subquery would mean votes.id.
const itemVotes = sql<number>`(select count(*)::int from votes where votes.item_id = items.id and votes.confirmed)`;
const requestVotes = sql<number>`(select count(*)::int from votes where votes.request_id = requests.id and votes.confirmed)`;

/**
 * Everything the Requests triage screen shows for the board: every request (merged ones too, for the All filter),
 * the roadmap items it can link to, the statuses, the decline templates, and "possible duplicate" hints.
 * Read at request time (not cached): it's the team's working view, and every action re-renders it.
 */
export async function triageData(scope: AdminScope): Promise<TriageData> {
  const boardId = scope.board.id;
  const settings = boardSettings(scope.board);
  const [statusRows, itemRows, requestRows, voterRows] = await Promise.all([
    db.select().from(statuses).where(eq(statuses.boardId, boardId)).orderBy(asc(statuses.position)),
    db
      .select({
        id: items.id,
        title: items.title,
        description: items.description,
        type: items.type,
        statusId: items.statusId,
        votes: itemVotes,
      })
      .from(items)
      .where(and(eq(items.boardId, boardId), isNull(items.archivedAt)))
      .orderBy(asc(items.position)),
    db
      .select({
        id: requests.id,
        title: requests.title,
        description: requests.description,
        type: requests.type,
        status: requests.status,
        authorName: visitors.name,
        authorEmail: visitors.email,
        createdAt: requests.createdAt,
        votes: requestVotes,
        itemId: requests.itemId,
        mergedIntoId: requests.mergedIntoId,
        declineReason: requests.declineReason,
        reply: requests.reply,
        replyBy: users.name,
      })
      .from(requests)
      .leftJoin(visitors, eq(visitors.id, requests.authorId))
      .leftJoin(users, eq(users.id, requests.replyById))
      .where(eq(requests.boardId, boardId))
      .orderBy(desc(requests.createdAt)),
    // The first three confirmed voters on each request, earliest first.
    db.execute<{ request_id: string; name: string | null; email: string }>(sql`
      select request_id, name, email from (
        select ${votes.requestId} as request_id, ${visitors.name} as name, ${visitors.email} as email,
               row_number() over (partition by ${votes.requestId} order by ${votes.createdAt}, ${votes.id}) as n
        from ${votes} join ${visitors} on ${visitors.id} = ${votes.visitorId}
        where ${votes.boardId} = ${boardId} and ${votes.requestId} is not null and ${votes.confirmed}
      ) v where n <= 3`),
  ]);

  const statusViews: StatusView[] = statusRows.map((s) => ({
    id: s.id,
    kind: s.kind,
    label: s.label,
    description: s.description?.trim() || KIND_SAY[s.kind],
    tone: s.color,
  }));
  const doneIds = new Set(statusRows.filter((s) => s.kind === "done").map((s) => s.id));
  const triageItems: TriageItem[] = itemRows.map((i) => ({ ...i, done: doneIds.has(i.statusId) }));

  const voters = new Map<string, string[]>();
  for (const v of voterRows) {
    const list = voters.get(v.request_id) ?? [];
    list.push(who(v.name, v.email));
    voters.set(v.request_id, list);
  }

  const now = isoDay(new Date());
  const out: TriageRequest[] = requestRows.map((r) => {
    const iso = isoDay(r.createdAt);
    return {
      id: r.id,
      title: r.title,
      description: r.description,
      type: r.type,
      status: r.status,
      author: who(r.authorName, r.authorEmail),
      created: { iso: r.createdAt.toISOString(), ago: relative(iso, now), short: shortDate(iso, true), long: longDate(iso), at: r.createdAt.toISOString() },
      votes: r.votes,
      voters: voters.get(r.id) ?? [],
      itemId: r.itemId,
      mergedIntoId: r.mergedIntoId,
      declineReason: r.declineReason,
      reply: r.reply ? { text: r.reply, by: r.replyBy ?? scope.board.name } : null,
      dup: null,
    };
  });

  if (settings.requests.suggestDuplicates) markDuplicates(out, triageItems);

  return {
    requests: out,
    items: triageItems,
    statuses: statusViews,
    templates: settings.requests.declineTemplates,
    suggestDuplicates: settings.requests.suggestDuplicates,
    publicUrl: publicUrl(scope.board),
    me: scope.user.name,
  };
}

/**
 * Marks each undecided request that seems to repeat an earlier request, or a roadmap item, as a possible duplicate.
 * Only earlier requests count: the later one is the duplicate. An accepted request stands for the item it became.
 */
function markDuplicates(list: TriageRequest[], itemList: TriageItem[]) {
  const live = list.filter((r) => r.status !== "merged");
  const m = matcher([...live, ...itemList]);
  const at = (r: TriageRequest) => Date.parse(r.created.iso);
  // Candidates are the same objects the matcher saw, so it parses each text once.
  const ref = new Map<Doc, { kind: "request" | "item"; id: string; at: number }>();
  const openItems = new Set(itemList.filter((i) => !i.done).map((i) => i.id));
  for (const i of itemList) if (!i.done) ref.set(i, { kind: "item", id: i.id, at: -Infinity });
  for (const x of live) {
    if (x.status === "new" || x.status === "review") ref.set(x, { kind: "request", id: x.id, at: at(x) });
    else if (x.status === "accepted" && x.itemId && openItems.has(x.itemId)) ref.set(x, { kind: "item", id: x.itemId, at: at(x) });
  }
  const pool = [...ref.entries()];

  for (const r of live) {
    if (r.status !== "new" && r.status !== "review" && r.status !== "pending") continue;
    const mine = at(r);
    const cands = pool.filter(([d, x]) => d !== r && x.at < mine).map(([d]) => d);
    const best = likelyDuplicate(r, cands, m);
    if (best) {
      const { kind, id } = ref.get(best.doc)!;
      r.dup = { kind, id };
    }
  }
}
