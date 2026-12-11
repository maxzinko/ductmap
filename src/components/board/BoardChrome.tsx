import type { ReactNode } from "react";
import type { Board } from "@/lib/board";
import { showsBadge } from "@/lib/badge";
import { settingsOf } from "@/lib/board-view";
import { brandCss } from "@/lib/palette";
import { getStatuses } from "@/lib/public-data";
import { reportHref } from "@/lib/report";
import { appUrl, mode } from "@/lib/server/instance";
import { boardOrigin } from "@/lib/server/notify";
import { Ripples } from "../ui/Ripples";
import { BoardProviders } from "./BoardProviders";
import { Footer } from "./Footer";
import { Header } from "./Header";

/**
 * A board's frame around a page: its colours, the top bar, the footer, and the client providers (snackbar, visitor,
 * Suggest a feature). The public board pages (app/s/[host]) and the visitor's email pages (app/v) share it.
 */
export async function BoardChrome({ board, mainClassName, children }: { board: Board; mainClassName: string; children: ReactNode }) {
  const [statuses, settings] = [await getStatuses(board.id), settingsOf(board)];
  const tones = statuses.map((s) => s.color);

  return (
    <BoardProviders boardName={board.name} settings={settings}>
      {/* The board's palette, generated from its brand colour. Later in the document than globals.css, so it wins. */}
      <style>{brandCss(board.brandColor)}</style>
      <Header name={board.name} logoUrl={board.logoUrl} tones={tones} sections={settings.sections} />
      <main className={mainClassName}>{children}</main>
      <Footer
        name={board.name}
        slug={board.slug}
        tones={tones}
        logoUrl={board.logoUrl}
        dock={settings.sections.requests}
        badge={showsBadge(board)}
        report={boardReport(board)}
      />
      <Ripples />
    </BoardProviders>
  );
}

/** The footer's "Report" link, in the cloud only (lib/report.ts). Self-hosted, whoever runs the server is who to ask. */
export const boardReport = (board: Board) => (mode() === "cloud" ? reportHref(appUrl(), new URL(boardOrigin(board)).host) : null);
