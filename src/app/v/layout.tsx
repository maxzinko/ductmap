import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BoardChrome } from "@/components/board/BoardChrome";
import { HeaderFallback } from "@/components/board/Header";
import styles from "../s/[host]/layout.module.css";
import { hostBoard } from "./board";

export const metadata: Metadata = { robots: { index: false } };

/**
 * The visitor's pages behind links in emails (/v/preferences, /v/unsubscribed), in the board's own frame: its
 * colours, logo, name, tabs and footer. (The links' route handlers, /v/confirm and /v/unsubscribe, live here too.)
 */
export default function VisitorLayout({ children }: LayoutProps<"/v">) {
  return (
    <Suspense
      fallback={
        <>
          <HeaderFallback />
          <main className={styles.main} />
        </>
      }
    >
      <Frame>{children}</Frame>
    </Suspense>
  );
}

async function Frame({ children }: { children: React.ReactNode }) {
  const board = await hostBoard();
  if (!board) notFound();
  // A suspended board's links keep working (so nobody is stuck on a list), in a plain frame without its name or look.
  if (board.suspendedAt) return <main className={styles.main}>{children}</main>;
  return (
    <BoardChrome board={board} mainClassName={styles.main}>
      {children}
    </BoardChrome>
  );
}
