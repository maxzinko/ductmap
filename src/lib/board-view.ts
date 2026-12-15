/**
 * Builds the public page's view models (view.ts) from the cached read models in public-data.ts.
 * Server only: it reaches the database through public-data.
 */
import { cacheLife } from "next/cache";
import { boardSettingsDefaults } from "@/db/schema";
import type { Board } from "./board";
import { isoDay, longDate, publicName, relative, shortDate, target } from "./format";
import { artFromStored, fallbackPlaces } from "./changelog-draft";
import { parsePostBody } from "./post-body";
import { getChangelog, getRequests, getRoadmap } from "./public-data";
import {
  KIND_SAY,
  NOTE_TAG,
  RELEASE_TONES,
  REQUEST_STATUS,
  type BoardSettingsView,
  type BoardView,
  type DateView,
  type DetailData,
  type ItemDetail,
  type ItemView,
  type PostView,
  type RequestStatus,
  type StatusView,
} from "./view";

export function settingsOf(board: Board): BoardSettingsView {
  const s = { ...boardSettingsDefaults, ...board.settings };
  return {
    showBugs: s.showBugs !== false,
    showVotes: s.showVotes !== false,
    showFilterCounts: s.showFilterCounts === true,
    sections: { ...boardSettingsDefaults.sections, ...board.settings?.sections },
    suggestDuplicates: board.settings?.requests?.suggestDuplicates !== false,
  };
}

/** Today as an ISO day. Cached briefly, so pages stay cacheable while "2 days ago" stays right. */
export async function today(): Promise<string> {
  "use cache";
  cacheLife("minutes");
  return isoDay(new Date());
}

const dateView = (iso: string, now: string): DateView => ({ iso, short: shortDate(iso), long: longDate(iso), ago: relative(iso, now) });
/** A moment's date: its UTC day, and the moment itself for the reader's browser to write in their time zone. */
const momentView = (at: Date, now: string): DateView => ({ ...dateView(isoDay(at), now), at: at.toISOString() });

const REQUEST_FROM_DB: Record<string, RequestStatus> = { new: "open", review: "review", accepted: "accepted", declined: "declined" };

/** Everything the public page shows for a board. The pieces are cached per board (see public-data.ts). */
export async function boardView(board: Board): Promise<BoardView> {
  const settings = settingsOf(board);
  const [now, roadmap, requests, posts] = await Promise.all([
    today(),
    getRoadmap(board.id),
    settings.sections.requests ? getRequests(board.id) : Promise.resolve([]),
    settings.sections.changelog ? getChangelog(board.id) : Promise.resolve([]),
  ]);

  const statuses: StatusView[] = roadmap.statuses.map((s) => ({
    id: s.id,
    kind: s.kind,
    label: s.label,
    description: s.description?.trim() || KIND_SAY[s.kind],
    tone: s.color,
  }));
  const items: ItemView[] = roadmap.items
    .filter((i) => settings.showBugs || i.type !== "bug")
    .map((i) => ({
      id: i.id,
      type: i.type,
      statusId: i.statusId,
      title: i.title,
      description: i.description,
      area: i.area,
      votes: i.votes,
      target: target(i.targetKind, i.targetValue),
      shipped: i.shippedOn ? dateView(i.shippedOn, now) : null,
      updated: momentView(i.updatedAt, now),
    }));
  const itemStatus = new Map(items.map((i) => [i.id, i.statusId]));
  const doneTone = statuses.find((s) => s.kind === "done")?.tone ?? "green";
  const places = fallbackPlaces(posts);

  return {
    statuses,
    items,
    requests: requests.map((r) => ({
      id: r.id,
      title: r.title,
      description: r.description,
      status: REQUEST_FROM_DB[r.status] ?? "open",
      author: publicName(r.author) ?? "Someone",
      itemId: r.itemId && itemStatus.has(r.itemId) ? r.itemId : null,
      votes: r.votes,
      created: momentView(r.createdAt, now),
      reply: r.reply ? { text: r.reply, by: r.replyBy ?? "The team" } : null,
      declineReason: r.status === "declined" ? r.declineReason : null,
    })),
    posts: posts.map((p) => {
      const body = parsePostBody(p.body);
      const k = places.get(p.id) ?? 0;
      const art = artFromStored(p.art, { color: RELEASE_TONES[k % RELEASE_TONES.length], seed: k % 6 }, doneTone);
      return {
        id: p.id,
        version: p.version,
        title: p.title,
        tags: p.tags.filter((t): t is PostView["tags"][number] => t in NOTE_TAG),
        date: momentView(p.publishedAt, now),
        prose: body.prose,
        notes: body.notes,
        items: p.items.map((i) => ({ ...i, statusId: itemStatus.get(i.id) ?? null })),
        tone: art.color,
        art: art.mode === "image" && art.url ? { kind: "image", url: art.url } : art.mode === "none" ? { kind: "none" } : { kind: "shapes", seed: art.seed },
      };
    }),
  };
}

export function detailData(view: BoardView, settings: BoardSettingsView): DetailData {
  const done = new Set(view.statuses.filter((s) => s.kind === "done").map((s) => s.id));
  const items: Record<string, ItemDetail> = {};
  for (const i of view.items) {
    const post = done.has(i.statusId) ? view.posts.find((p) => p.items.some((x) => x.id === i.id)) : undefined;
    const req = view.requests.find((r) => r.itemId === i.id);
    items[i.id] = {
      ...i,
      entry: post
        ? {
            id: post.id,
            label: `Released in ${post.version ? `v${post.version} · ` : ""}${shortDate(post.date.iso, true)}`,
            title: post.title,
            tone: post.tone,
          }
        : null,
      request: req ? { id: req.id, author: req.author, title: req.title, tone: REQUEST_STATUS[req.status].tone } : null,
    };
  }
  return {
    statuses: view.statuses,
    items,
    requests: Object.fromEntries(view.requests.map((r) => [r.id, r])),
    showVotes: settings.showVotes,
    sections: settings.sections,
  };
}
