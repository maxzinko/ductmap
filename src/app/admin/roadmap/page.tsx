import { Suspense } from "react";
import type { Metadata } from "next";
import { RoadmapScreen } from "@/components/admin/roadmap/RoadmapScreen";
import { RoadmapSkeleton } from "@/components/admin/roadmap/RoadmapSkeleton";
import { roadmapData } from "@/lib/server/admin-roadmap";
import { adminFrame } from "../context";

export const metadata: Metadata = { title: "Roadmap" };

/**
 * The admin roadmap (prototypes/32-admin-roadmap.html): every item in its status, in Blocks, List or Timeline, with
 * quick add, drag and drop, the item editor and close-the-loop emails. Editors and up can change everything here;
 * statuses themselves are edited in Settings.
 */
export default function RoadmapPage() {
  return (
    <Suspense fallback={<RoadmapSkeleton />}>
      <Roadmap />
    </Suspense>
  );
}

async function Roadmap() {
  const { scope } = await adminFrame(); // request time: reads the session
  if (!scope) return null; // the layout shows sign-in or the no-team screen
  return <RoadmapScreen data={await roadmapData(scope)} />;
}
