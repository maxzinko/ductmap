import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import type { PreviewBrand } from "@/components/setup/PublicPreview";
import { findBoard } from "@/lib/board";
import { ownBoard } from "@/components/site/own-board";
import { getRoadmap } from "@/lib/public-data";

/**
 * Our own roadmap, as the hero's preview draws it: the real items and statuses, the roadmap tab only (the preview's
 * requests and changelog tabs are samples, which mustn't pass for ours).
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
    const { statuses, items } = await getRoadmap(board.id);
    cacheLife("max");
    // Only the board's own tag: every other board's settings save expires "boards", and each would wake the database.
    cacheTag(`board:${board.id}`);
    const kindOf = new Map(statuses.map((st) => [st.id, st.kind]));
    return {
      name: board.name,
      tagline: board.tagline ?? "",
      logoUrl: board.logoUrl,
      sections: { roadmap: true, requests: false, changelog: false },
      statuses: statuses.map((st) => ({ kind: st.kind, label: st.label, description: st.description ?? "", color: st.color })),
      showBugs: board.settings?.showBugs !== false,
      showVotes: board.settings?.showVotes !== false,
      items: items.flatMap((i) => {
        const kind = kindOf.get(i.statusId);
        return kind ? [{ title: i.title, type: i.type, kind, votes: i.votes, sample: false }] : [];
      }),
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
