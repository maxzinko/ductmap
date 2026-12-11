import { boardForHost } from "@/lib/board";
import { settingsOf } from "@/lib/board-view";
import { changelogRss } from "@/lib/feed";
import { getChangelog, getRoadmap } from "@/lib/public-data";
import { boardOrigin } from "@/lib/server/notify";

/**
 * `/changelog.rss` (the proxy sends it here, like the board's pages). Links point at the board's own address, the
 * one its emails use, so a feed fetched over a LAN address still links to the public site.
 */
export async function GET(_request: Request, { params }: RouteContext<"/s/[host]/changelog.rss">) {
  const board = await boardForHost((await params).host);
  const settings = board && settingsOf(board);
  if (!board || board.suspendedAt || !settings?.sections.changelog) return new Response("Not found", { status: 404 });
  const [posts, roadmap] = await Promise.all([getChangelog(board.id), settings.sections.roadmap ? getRoadmap(board.id) : null]);
  // The items the roadmap page shows (bugs only when they're on), so "Closes …" links open something.
  const onRoadmap = new Set((roadmap?.items ?? []).filter((i) => settings.showBugs || i.type !== "bug").map((i) => i.id));
  const body = changelogRss({ name: board.name, tagline: board.tagline, origin: boardOrigin(board), onRoadmap }, posts);
  return new Response(body, {
    // Short, so a proxy or CDN in front doesn't hold a new post back for long.
    headers: { "Content-Type": "application/rss+xml; charset=utf-8", "Cache-Control": "public, max-age=60" },
  });
}
