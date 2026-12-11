"use client";

import { useLayoutEffect, useRef, useState } from "react";
import type { PostView, StatusView } from "@/lib/view";
import { ChangelogPost } from "../../changelog/ChangelogPost";
import { Button } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import { PieceLayers, segmentedStyles as sg } from "../../ui/Segmented";
import s from "./Changelog.module.css";

type Device = "desktop" | "phone";

/**
 * The live preview: the exact public card (components/changelog/ChangelogPost) in a quiet browser frame, at desktop
 * (880px) or phone (358px) width, scaled down to fit the column. Until someone picks a size it follows the room
 * there is.
 */
export function Preview({
  post,
  statuses,
  host,
  live,
  onEmail,
}: {
  post: PostView;
  statuses: StatusView[];
  host: string;
  live: boolean;
  onEmail: () => void;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState<Device | null>(null);
  const [width, setWidth] = useState(0);

  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const device: Device = picked ?? (width && width / 880 < 0.62 ? "phone" : "desktop");
  const cw = device === "desktop" ? 880 : 358;
  const zoom = width ? Math.min(1, (width - (device === "phone" ? 20 : 0)) / cw) : 1;

  return (
    <div className={s.pv} aria-label="Live preview" role="region">
      <div className={s.pvBar}>
        <span className={s.pvL}>Live preview</span>
        <span className={s.pvUrl}>
          <Icon name="public" />
          <span>{host}</span>
        </span>
        <div className={`${sg.sg} ${sg.seg} ${s.devSeg}`} role="group" aria-label="Preview size">
          {(["desktop", "phone"] as const).map((d) => (
            <button key={d} type="button" className={`${sg.piece} ${device === d ? sg.on : ""}`} aria-pressed={device === d} onClick={() => setPicked(d)}>
              <PieceLayers>
                <Icon name={d === "desktop" ? "desktop_windows" : "smartphone"} />
                <span className="sr">{d === "desktop" ? "Desktop" : "Phone"}</span>
              </PieceLayers>
            </button>
          ))}
        </div>
      </div>
      <div className={s.pvStage} ref={stage} data-dev={device}>
        <div className={s.pvCanvas} style={{ width: cw, zoom }}>
          <ChangelogPost post={post} statuses={statuses} preview />
        </div>
      </div>
      <div className={s.pvUnder}>
        <span className={s.hint}>Exactly what visitors see{live ? "" : " once it’s out"}.</span>
        <Button variant="text" size="sm" onClick={onEmail}>
          <Icon name="mail" />
          Email preview
        </Button>
      </div>
    </div>
  );
}
