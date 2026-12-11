import { notFound, redirect } from "next/navigation";
import { boardForHost } from "@/lib/board";
import { boardView, detailData, settingsOf } from "@/lib/board-view";
import type { Section } from "@/lib/view";

const HREF: Record<Section, string> = { roadmap: "/", requests: "/requests", changelog: "/changelog" };

/**
 * The board behind a public page, with everything the page shows. A section the owner switched off is not found;
 * the home page sends visitors to the first section that's on.
 */
export async function loadBoardPage(params: Promise<{ host: string }>, section: Section) {
  const board = await boardForHost((await params).host);
  // The proxy already sends a suspended board's pages to /unavailable; this holds if it couldn't tell.
  if (!board || board.suspendedAt) notFound();
  const settings = settingsOf(board);
  if (!settings.sections[section]) {
    const first = (Object.keys(HREF) as Section[]).find((s) => settings.sections[s]);
    if (section === "roadmap" && first) redirect(HREF[first]);
    notFound();
  }
  const view = await boardView(board);
  return { board, settings, view, detail: detailData(view, settings) };
}
