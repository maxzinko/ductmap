import { Suspense } from "react";
import type { Metadata } from "next";
import { DetailProvider } from "@/components/detail/DetailProvider";
import { RequestsView } from "@/components/requests/RequestsView";
import { ViewEnter } from "@/components/ui/ViewEnter";
import { VisitorLanding } from "@/components/visitor/VisitorLanding";
import { loadBoardPage } from "../board-page";

export const metadata: Metadata = { title: "Requests" };

export default function RequestsPage({ params }: PageProps<"/s/[host]/requests">) {
  return (
    <Suspense>
      <Requests params={params} />
    </Suspense>
  );
}

async function Requests({ params }: Pick<PageProps<"/s/[host]/requests">, "params">) {
  const { settings, view, detail } = await loadBoardPage(params, "requests");
  return (
    <ViewEnter>
      <DetailProvider data={detail}>
        <VisitorLanding />
        <RequestsView requests={view.requests} latest={settings.sections.changelog ? (view.posts[0] ?? null) : null} />
      </DetailProvider>
    </ViewEnter>
  );
}
