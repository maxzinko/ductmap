import { Suspense } from "react";
import Link from "next/link";
import { headers } from "next/headers";
import { buttonClass } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { boardForHost } from "@/lib/board";
import { settingsOf } from "@/lib/board-view";
import { NotFoundBody } from "./NotFound";

/**
 * A miss on a public board (an old link, a typo, a section the owner switched off), for inside the board's own
 * frame and colours. The ways back follow the sections the board has on.
 */
export function BoardNotFound() {
  return (
    <NotFoundBody
      onBoard
      lede="We looked everywhere, even under Backlog. The link may be old, or have a typo in it."
      actions={
        <Suspense fallback={<HomeLink label="Go to the roadmap" />}>
          <Actions />
        </Suspense>
      }
    />
  );
}

function HomeLink({ label }: { label: string }) {
  return (
    <Link className={buttonClass("filled")} href="/">
      <Icon name="view_kanban" />
      {label}
    </Link>
  );
}

/** Ways back, for the sections this board has on. */
async function Actions() {
  const h = await headers();
  const host = (h.get("x-forwarded-host") ?? h.get("host") ?? "localhost").toLowerCase();
  const board = await boardForHost(encodeURIComponent(host));
  const sections = board ? settingsOf(board).sections : { roadmap: true, requests: false, changelog: false };
  const home = sections.roadmap ? "Go to the roadmap" : sections.requests ? "Go to requests" : sections.changelog ? "Go to the changelog" : "Go to the home page";
  return (
    <>
      <HomeLink label={home} />
      {sections.requests && (
        <Link className={buttonClass("tonal")} href="/requests">
          <Icon name="search" />
          Search requests
        </Link>
      )}
    </>
  );
}
