import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { settingsWithDefaults } from "@/db/schema";
import { BrokenLink } from "@/components/visitor/BrokenLink";
import { Unsubscribed } from "@/components/visitor/Preferences";
import { visitorFromPrefToken } from "@/lib/server/visitors";
import { hostBoard } from "../board";

export async function generateMetadata(): Promise<Metadata> {
  const board = await hostBoard();
  return { title: board && !board.suspendedAt ? `Unsubscribed · ${board.name}` : "Unsubscribed" };
}

/**
 * Where an email's unsubscribe link lands (GET /v/unsubscribe redirects here; prototype 38 #unsubscribed). The page
 * unsubscribes once it's open in a browser, so a mail scanner opening the link doesn't, and offers Undo.
 */
export default function UnsubscribedPage({ searchParams }: PageProps<"/v/unsubscribed">) {
  return (
    <Suspense>
      <Unsub searchParams={searchParams} />
    </Suspense>
  );
}

async function Unsub({ searchParams }: Pick<PageProps<"/v/unsubscribed">, "searchParams">) {
  const board = await hostBoard();
  if (!board) notFound();
  await connection(); // the token check reads the instance secret, per request
  const t = (await searchParams).t;
  const token = typeof t === "string" ? t : "";
  const v = await visitorFromPrefToken(token, board.id);
  // A suspended board's name isn't shown to someone without a working link.
  if (!v) return board.suspendedAt ? notFound() : <BrokenLink boardName={board.name} />;
  const digest = settingsWithDefaults(board.settings).changelog.digest === "weekly" ? "weekly" : "every";
  return <Unsubscribed token={token} email={v.email} boardName={board.name} fallback={{ updates: true, changelog: digest }} />;
}
