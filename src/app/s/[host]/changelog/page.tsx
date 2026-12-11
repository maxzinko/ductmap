import { Suspense } from "react";
import type { Metadata } from "next";
import { ChangelogView } from "@/components/changelog/ChangelogView";
import { DetailProvider } from "@/components/detail/DetailProvider";
import { ViewEnter } from "@/components/ui/ViewEnter";
import { VisitorLanding } from "@/components/visitor/VisitorLanding";
import { loadBoardPage } from "../board-page";

export const metadata: Metadata = { title: "Changelog" };

export default function ChangelogPage({ params }: PageProps<"/s/[host]/changelog">) {
  return (
    <Suspense>
      <Changelog params={params} />
    </Suspense>
  );
}

async function Changelog({ params }: Pick<PageProps<"/s/[host]/changelog">, "params">) {
  const { view, detail } = await loadBoardPage(params, "changelog");
  return (
    <ViewEnter>
      <DetailProvider data={detail}>
        <VisitorLanding />
        <ChangelogView posts={view.posts} statuses={view.statuses} />
      </DetailProvider>
    </ViewEnter>
  );
}
