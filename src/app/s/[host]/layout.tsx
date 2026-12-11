import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BoardChrome } from "@/components/board/BoardChrome";
import { HeaderFallback } from "@/components/board/Header";
import { boardForHost } from "@/lib/board";
import { settingsOf } from "@/lib/board-view";
import { ownerVerified } from "@/lib/public-data";
import styles from "./layout.module.css";

export async function generateMetadata({ params }: LayoutProps<"/s/[host]">): Promise<Metadata> {
  const board = await boardForHost((await params).host);
  if (!board || board.suspendedAt) return {};
  // Cloud boards stay out of search until the owner's email is verified (GitHub, Google and email links all verify).
  const hidden = process.env.DUCTMAP_MODE === "cloud" && !(await ownerVerified(board.id));
  return {
    ...(hidden && { robots: { index: false, follow: false } }),
    title: { template: `%s · ${board.name}`, default: board.name },
    description: board.tagline || `What ${board.name} is making: the roadmap, feature requests and changelog.`,
    ...(settingsOf(board).sections.changelog && {
      alternates: { types: { "application/rss+xml": [{ url: "/changelog.rss", title: `${board.name} changelog` }] } },
    }),
  };
}

/**
 * The public board page's frame, shared by Roadmap, Requests and Changelog: the top bar, the footer and the board's
 * colours. It stays mounted while visitors move between the three, so the tabs can animate from one to the next.
 * Everything here depends on the host, so it sits in Suspense; the static shell is just the empty bar.
 */
export default function BoardLayout({ children, params }: LayoutProps<"/s/[host]">) {
  return (
    <Suspense
      fallback={
        <>
          <HeaderFallback />
          <main className={styles.main} />
        </>
      }
    >
      <BoardFrame params={params}>{children}</BoardFrame>
    </Suspense>
  );
}

async function BoardFrame({ params, children }: Pick<LayoutProps<"/s/[host]">, "params" | "children">) {
  const board = await boardForHost((await params).host);
  // A suspended board's frame isn't shown either, if the proxy couldn't tell (see board-page.ts).
  if (!board || board.suspendedAt) notFound();
  return (
    <BoardChrome board={board} mainClassName={styles.main}>
      {children}
    </BoardChrome>
  );
}
