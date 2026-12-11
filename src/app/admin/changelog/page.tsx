import { connection } from "next/server";
import { Suspense } from "react";
import type { Metadata } from "next";
import { ChangelogList, ChangelogListSkeleton } from "@/components/admin/changelog/ChangelogList";
import { adminScope } from "@/lib/server/admin";
import { changelogList } from "@/lib/server/admin-changelog";

export const metadata: Metadata = { title: "Changelog" };

/**
 * The admin's Changelog (prototypes/33-admin-changelog.html): the "shipped since your last post" nudge, drafts and
 * scheduled posts as tonal cards, published posts as a grouped list.
 */
export default function ChangelogPage() {
  return (
    <Suspense fallback={<ChangelogListSkeleton />}>
      <List />
    </Suspense>
  );
}

async function List() {
  await connection(); // request time: the session check reads the clock
  const scope = await adminScope();
  if (!scope) return null;
  return <ChangelogList data={await changelogList(scope.board)} />;
}
