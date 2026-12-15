import { Suspense } from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Preferences } from "@/components/visitor/Preferences";
import { BrokenLink } from "@/components/visitor/BrokenLink";
import { preferences, visitorData, visitorFromPrefToken } from "@/lib/server/visitors";
import { hostBoard } from "../board";

export async function generateMetadata(): Promise<Metadata> {
  const board = await hostBoard();
  return { title: board && !board.suspendedAt ? `Email preferences · ${board.name}` : "Email preferences" };
}

/** Email preferences from the link in an email footer (prototype 38 #preferences). The link's token says who. */
export default function PreferencesPage({ searchParams }: PageProps<"/v/preferences">) {
  return (
    <Suspense>
      <Prefs searchParams={searchParams} />
    </Suspense>
  );
}

async function Prefs({ searchParams }: Pick<PageProps<"/v/preferences">, "searchParams">) {
  const board = await hostBoard();
  if (!board) notFound();
  await connection(); // the token check reads the instance secret, per request
  const t = (await searchParams).t;
  const token = typeof t === "string" ? t : "";
  const v = await visitorFromPrefToken(token, board.id);
  // A suspended board's name isn't shown to someone without a working link.
  if (!v) return board.suspendedAt ? notFound() : <BrokenLink boardName={board.name} />;
  const [prefs, data, h] = await Promise.all([preferences(v.id), visitorData(board, v.id), headers()]);
  const host = board.customDomain ?? (h.get("x-forwarded-host") ?? h.get("host") ?? "").split(",")[0].trim();
  return (
    <Preferences
      token={token}
      email={v.email}
      name={v.name}
      boardName={board.name}
      host={host}
      initial={{ updates: prefs.updates, changelog: prefs.changelog }}
      data={data}
    />
  );
}
