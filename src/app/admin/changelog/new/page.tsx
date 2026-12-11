import { connection } from "next/server";
import { Suspense } from "react";
import type { Metadata } from "next";
import { Composer } from "@/components/admin/changelog/Composer";
import { adminScope } from "@/lib/server/admin";
import { composerData } from "@/lib/server/admin-changelog";

export const metadata: Metadata = { title: "New post" };

/**
 * A new changelog post: first "What shipped?", then the composer. `?items=<id,…>` (from the roadmap editor) starts
 * with those items picked.
 */
export default function NewPostPage({ searchParams }: PageProps<"/admin/changelog/new">) {
  return (
    <Suspense>
      <NewPost searchParams={searchParams} />
    </Suspense>
  );
}

async function NewPost({ searchParams }: Pick<PageProps<"/admin/changelog/new">, "searchParams">) {
  await connection(); // request time: the session check reads the clock
  const scope = await adminScope();
  if (!scope) return null;
  const data = await composerData(scope.board, null);
  if (!data) return null;
  const raw = (await searchParams).items;
  const asked = (Array.isArray(raw) ? raw.join(",") : (raw ?? "")).split(",").filter(Boolean);
  const known = new Set(data.items.map((i) => i.id));
  return <Composer data={data} picked={asked.length ? asked.filter((id) => known.has(id)) : null} />;
}
