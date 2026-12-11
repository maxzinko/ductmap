"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import type { ArtState } from "@/lib/changelog-draft";
import type { ShapeName } from "@/lib/shapes";
import { NOTE_TAG, type PostArtView } from "@/lib/view";
import { ReleaseArt } from "../../changelog/ReleaseArt";
import { Icon, type IconName } from "../../ui/Icon";
import { Deco } from "../../ui/Shapes";
import s from "./Changelog.module.css";

/** Small pieces the changelog list and composer share. */

export const fmt = (n: number) => n.toLocaleString("en-US");
export const plural = (n: number, one: string, many = `${one}s`) => `${fmt(n)} ${n === 1 ? one : many}`;

export const artView = (a: ArtState): PostArtView =>
  a.mode === "image" && a.url ? { kind: "image", url: a.url } : a.mode === "none" ? { kind: "none" } : { kind: "shapes", seed: a.seed };

/** Art inside a box (a thumbnail, a card corner): shapes, the image, or a quiet icon for "no art". */
export function ArtFill({ art, slice, noneIcon = true }: { art: ArtState; slice?: boolean; noneIcon?: boolean }) {
  if (art.mode === "none") return noneIcon ? <Icon name="new_releases" /> : null;
  return <ReleaseArt art={artView(art)} slice={slice} />;
}

/** New / Improved / Fixed as small tags with a dot. */
export function MiniTags({ tags }: { tags: ("new" | "improved" | "fixed")[] }) {
  return (
    <span className={s.mtags}>
      {tags.map((t) => (
        <span key={t} className={s.mtag}>
          <i data-tone={NOTE_TAG[t].tone} />
          {NOTE_TAG[t].label}
        </span>
      ))}
    </span>
  );
}

/** An icon on a filled M3 shape that morphs while its block is hovered (the nudge, "What shipped?"). */
export function ShapeBadge({ icon, pair = ["cookie12", "burst12"] }: { icon: IconName; pair?: [ShapeName, ShapeName] }) {
  return (
    <span className={s.shpIc} aria-hidden="true">
      <Deco shape={pair} />
      <Icon name={icon} fill />
    </span>
  );
}

const noop = () => () => {};
/** True once we're in the browser: for text that depends on the viewer's time zone or clock. */
export function useClient() {
  return useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
}

const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n: number) => String(n).padStart(2, "0");

/** "Tue 1 Dec, 09:00" in the viewer's time zone. */
export function whenLabel(d: Date) {
  return `${DAY[d.getDay()]} ${d.getDate()} ${MON[d.getMonth()]}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** A moment in the viewer's own time zone; on the server (no zone yet) a stand-in in UTC. */
export function LocalWhen({ iso, children }: { iso: string; children?: (label: string) => ReactNode }) {
  const client = useClient();
  const d = new Date(iso);
  const label = client ? whenLabel(d) : `${DAY[d.getUTCDay()]} ${d.getUTCDate()} ${MON[d.getUTCMonth()]}, ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
  return <>{children ? children(label) : label}</>;
}
