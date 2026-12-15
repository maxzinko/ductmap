import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import type { PreviewBrand } from "@/components/setup/PublicPreview";
import { findBoard } from "@/lib/board";
import { ownBoard } from "@/components/site/own-board";
import { and, eq, gt, min, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { settingsWithDefaults } from "@/db/schema";
import { isoDay, longDate, publicName, shortDate } from "@/lib/format";
import { inlineText, parseInline, parsePostBody } from "@/lib/post-body";
import { getChangelog, getRequests, getRoadmap } from "@/lib/public-data";
import type { RequestStatus } from "@/lib/view";

const REQUEST_STATUS: Record<string, RequestStatus> = { new: "open", review: "review", accepted: "accepted", declined: "declined" };

const DAY = 86_400;

/** Plain text cut at a word, with an ellipsis. */
function clip(text: string, max: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1).replace(/\s+\S*$/, "")}…` : t;
}

/** A post's opening as plain text, cut at a word: its first paragraph, or else its first list item or note. */
function lede(body: string, max = 240): string {
  const { prose, notes } = parsePostBody(body);
  const first = prose[0];
  const src = first ? (first.kind === "p" ? first.text : (first.items[0] ?? "")) : (notes[0]?.text ?? "");
  return clip(inlineText(parseInline(src)), max);
}

/**
 * Our own board, as the hero's preview draws it: the real roadmap, requests and changelog (the sections it has on),
 * without the tagline (the hero says what Ductmap is). Dates are written out, not "3 days ago", since this is cached
 * for weeks.
 *
 * Cached until the board changes (its `board:` tag, which every edit expires), so the home page stays static and its
 * visits and uptime checks don't wake the database. Null when there's no such board (looked for again when a board
 * takes the address, which expires its `host:` tag, or hourly), or when the database can't be reached: the hero
 * then draws placeholder cards and tries again a minute later. That short life still prerenders (Next's minimum
 * expire is 5 minutes), so a failed regeneration doesn't leave the page dynamic.
 *
 * Suspending our board with scripts/suspend-board.mts expires nothing (it's raw SQL): the hero catches up at the
 * board's next edit.
 */
export async function homeBoardPreview(): Promise<PreviewBrand | null> {
  "use cache";
  const { host } = ownBoard();
  // Outside the cloud findBoard answers any host with the only board, which isn't ours (and these pages aren't served).
  if (!host || process.env.DUCTMAP_MODE !== "cloud") {
    cacheLife("max");
    return null;
  }
  try {
    const board = await findBoard(host);
    if (!board || board.suspendedAt) {
      cacheLife("hours");
      cacheTag(`host:${host}`);
      return null;
    }
    const settings = settingsWithDefaults(board.settings);
    const { sections } = settings;
    const [{ statuses, items }, requests, posts] = await Promise.all([
      getRoadmap(board.id),
      sections.requests ? getRequests(board.id) : [],
      sections.changelog ? getChangelog(board.id) : [],
    ]);
    // A scheduled post goes live when its time comes, with no write to expire the tag: come back for it then. For an
    // hour after, keep coming back every 5 minutes, in case this read caught the changelog's own cache from before.
    const [next] = !sections.changelog ? [] : await db
      .select({ at: min(schema.posts.publishAt) })
      .from(schema.posts)
      .where(and(eq(schema.posts.boardId, board.id), eq(schema.posts.status, "scheduled"), gt(schema.posts.publishAt, sql`now() - interval '1 hour'`)));
    const until = next?.at ? Math.ceil((new Date(next.at).getTime() - Date.now()) / 1000) : null;
    const wait = until === null ? Infinity : until > 0 ? until + 60 : 300;
    // stale 300 is the least that keeps the hero in the page's static shell (Next's MIN_SHELL_STALE); expire too, at 300.
    if (wait < 30 * DAY) cacheLife({ stale: 300, revalidate: Math.max(60, wait), expire: 365 * DAY });
    else cacheLife("max");
    // Only the board's own tag: every other board's settings save expires "boards", and each would wake the database.
    cacheTag(`board:${board.id}`);
    const kindOf = new Map(statuses.map((st) => [st.id, st.kind]));
    return {
      name: board.name,
      tagline: "",
      logoUrl: board.logoUrl,
      sections,
      statuses: statuses.map((st) => ({ kind: st.kind, label: st.label, description: st.description ?? "", color: st.color })),
      showBugs: settings.showBugs,
      showVotes: settings.showVotes,
      items: items.flatMap((i) => {
        const kind = kindOf.get(i.statusId);
        return kind ? [{ title: i.title, type: i.type, kind, votes: i.votes, sample: false }] : [];
      }),
      // "Top requests", like the board's own page: open or under review first, then accepted, the most voted first,
      // as many as fit. Declined ones stay out of the hero.
      requests: requests
        .filter((r) => r.status !== "declined")
        .toSorted((a, b) => Number(a.status === "accepted") - Number(b.status === "accepted") || b.votes - a.votes)
        .slice(0, 5)
        .map((r) => ({
          title: r.title,
          body: clip(r.description, 200),
          votes: r.votes,
          status: REQUEST_STATUS[r.status] ?? "open",
          who: publicName(r.author) ?? "Someone",
          when: shortDate(isoDay(r.createdAt), true),
        })),
      posts: posts.slice(0, 5).map((p) => {
        const day = isoDay(p.publishedAt);
        return { date: longDate(day), short: shortDate(day), title: p.title, tags: p.tags, body: lede(p.body) };
      }),
      approve: settings.requests.whoCanPost === "approve",
      demo: true,
    };
  } catch (err) {
    // Expected in a build without a database (CI, Docker); worth a look anywhere else.
    console.warn(`[home] our own board isn't available for the hero: ${err instanceof Error ? (err.cause instanceof Error ? err.cause.message : err.message) : err}`);
    cacheLife({ stale: 60, revalidate: 60, expire: 300 });
    cacheTag(`host:${host}`);
    return null;
  }
}
