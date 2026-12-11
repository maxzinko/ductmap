import { Suspense } from "react";
import type { Metadata } from "next";
import { DetailProvider } from "@/components/detail/DetailProvider";
import { RoadmapView } from "@/components/roadmap/RoadmapView";
import { ViewEnter } from "@/components/ui/ViewEnter";
import { VisitorLanding } from "@/components/visitor/VisitorLanding";
import { boardForHost } from "@/lib/board";
import { loadBoardPage } from "./board-page";

// The layout's "%s · Board" title template doesn't reach a page in its own segment, so this one spells it out.
export async function generateMetadata({ params }: PageProps<"/s/[host]">): Promise<Metadata> {
  const board = await boardForHost((await params).host);
  return { title: board ? `Roadmap · ${board.name}` : "Roadmap" };
}

export default function RoadmapPage({ params }: PageProps<"/s/[host]">) {
  return (
    <Suspense>
      <Roadmap params={params} />
    </Suspense>
  );
}

async function Roadmap({ params }: Pick<PageProps<"/s/[host]">, "params">) {
  const { settings, view, detail } = await loadBoardPage(params, "roadmap");
  return (
    <ViewEnter>
      <DetailProvider data={detail}>
        <VisitorLanding />
        <RoadmapView
          statuses={view.statuses}
          items={view.items}
          showBugs={settings.showBugs}
          showVotes={settings.showVotes}
          showFilterCounts={settings.showFilterCounts}
          changelog={settings.sections.changelog}
          requests={settings.sections.requests}
        />
      </DetailProvider>
    </ViewEnter>
  );
}
