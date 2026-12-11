import { connection } from "next/server";
import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { AdminPage } from "@/components/admin/AdminPage";
import { Composer } from "@/components/admin/changelog/Composer";
import { EmptyState } from "@/components/admin/States";
import { buttonClass } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { adminScope } from "@/lib/server/admin";
import { composerData } from "@/lib/server/admin-changelog";

export const metadata: Metadata = { title: "Post" };

/** One changelog post in the composer: a draft, a scheduled post or a published one. */
export default function PostPage({ params }: PageProps<"/admin/changelog/[id]">) {
  return (
    <Suspense>
      <Post params={params} />
    </Suspense>
  );
}

async function Post({ params }: Pick<PageProps<"/admin/changelog/[id]">, "params">) {
  await connection(); // request time: the session check reads the clock
  const scope = await adminScope();
  if (!scope) return null;
  const { id } = await params;
  const data = /^[0-9a-f-]{36}$/i.test(id) ? await composerData(scope.board, id) : null;
  if (!data) {
    return (
      <AdminPage title="Changelog">
        <EmptyState
          title="This post is gone"
          tone="gray"
          actions={
            <Link className={buttonClass("strong")} href="/admin/changelog" data-tone="gray">
              <Icon name="arrow_back" />
              Back to the changelog
            </Link>
          }
        >
          Someone may have deleted it, or the link is wrong.
        </EmptyState>
      </AdminPage>
    );
  }
  return <Composer key={id} data={data} picked={null} />;
}
