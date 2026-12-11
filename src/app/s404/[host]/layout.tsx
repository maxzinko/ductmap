import { showsBadge } from "@/lib/badge";
import { Suspense } from "react";
import { boardReport } from "@/components/board/BoardChrome";
import { Footer } from "@/components/board/Footer";
import { Header, HeaderFallback } from "@/components/board/Header";
import { BoardProviders } from "@/components/board/BoardProviders";
import { Ripples } from "@/components/ui/Ripples";
import { boardForHost } from "@/lib/board";
import { settingsOf } from "@/lib/board-view";
import { brandCss } from "@/lib/palette";
import { getStatuses } from "@/lib/public-data";
import styles from "../../s/[host]/layout.module.css";

/**
 * The frame for a miss on a board's address (src/proxy.ts rewrites unknown paths here). Unlike the board's own
 * layout, the page area doesn't wait for the board: the 404 inside it is decided while prerendering, so the response
 * goes out with a real 404 status, and the board's bar, colours and footer stream in around it.
 */
export default function MissingLayout({ children, params }: LayoutProps<"/s404/[host]">) {
  return (
    <>
      <Suspense fallback={<HeaderFallback />}>
        <Bar params={params} />
      </Suspense>
      <main className={styles.main}>{children}</main>
      <Suspense>
        <Foot params={params} />
      </Suspense>
      <Ripples />
    </>
  );
}

async function boardOf(params: LayoutProps<"/s404/[host]">["params"]) {
  const board = await boardForHost((await params).host);
  if (!board || board.suspendedAt) return null;
  const settings = settingsOf(board);
  return { board, tones: (await getStatuses(board.id)).map((s) => s.color), sections: settings.sections, settings };
}

async function Bar({ params }: Pick<LayoutProps<"/s404/[host]">, "params">) {
  const b = await boardOf(params);
  if (!b) return <HeaderFallback />;
  return (
    <BoardProviders boardName={b.board.name} settings={b.settings}>
      <style>{brandCss(b.board.brandColor)}</style>
      <Header name={b.board.name} logoUrl={b.board.logoUrl} tones={b.tones} sections={b.sections} />
    </BoardProviders>
  );
}

async function Foot({ params }: Pick<LayoutProps<"/s404/[host]">, "params">) {
  const b = await boardOf(params);
  if (!b) return null;
  return <Footer name={b.board.name} slug={b.board.slug} tones={b.tones} logoUrl={b.board.logoUrl} dock={b.sections.requests} badge={showsBadge(b.board)} report={boardReport(b.board)} />;
}
