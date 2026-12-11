"use client";

import type { CSSProperties } from "react";
import type { Tone } from "@/lib/view";
import { AdminPage } from "../AdminPage";
import { Skeleton } from "../States";
import { useRoadmapView } from "./useView";
import s from "./Roadmap.module.css";

/** While the roadmap loads: the blocks (or groups, or lanes) in the default status colours, shimmering. */
const TONES: Tone[] = ["gray", "violet", "amber", "green"];

export function RoadmapSkeleton() {
  const [view] = useRoadmapView();
  const rep = (n: number, cls: string) => Array.from({ length: n }, (_, k) => <Skeleton key={k} className={cls} />);
  let body;
  if (view === "list")
    body = (
      <div className={s.gl}>
        {TONES.map((t, k) => (
          <section key={t} className={s.grp} data-tone={t}>
            <Skeleton width={200} height={22} style={{ margin: "8px 12px 18px" }} />
            <div className={s.skCol}>{rep(3 - (k % 2), s.skRow)}</div>
          </section>
        ))}
      </div>
    );
  else if (view === "timeline")
    body = (
      <div className={s.tlScroll}>
        <div className={s.tl}>
          <div className={s.tlHc} />
          {Array.from({ length: 6 }, (_, k) => (
            <div key={k} className={s.tlHc}>
              <Skeleton width={90} height={18} />
            </div>
          ))}
          {TONES.slice(0, 3).flatMap((t, k) => [
            <div key={`l${t}`} className={s.tlLab} data-tone={t}>
              <Skeleton width={40} height={26} />
              <Skeleton width={100} height={18} style={{ marginTop: 8 }} />
            </div>,
            ...Array.from({ length: 6 }, (_, j) => (
              <div key={`${t}${j}`} className={`${s.tlCell}${j === 5 ? ` ${s.last}` : ""}`} data-tone={t}>
                {(j + k) % 3 === 0 && <Skeleton className={s.skCard} height={64} />}
              </div>
            )),
          ])}
        </div>
      </div>
    );
  else
    body = (
      <div className={s.panels} data-cols={4} style={{ "--cols": 4 } as CSSProperties}>
        {TONES.map((t, k) => (
          <section key={t} className={s.panel} data-tone={t}>
            <Skeleton className={s.skN} />
            <Skeleton className={s.skT} />
            <Skeleton className={s.skS} />
            <div className={s.skCol}>{rep(4 - (k % 2), s.skCard)}</div>
          </section>
        ))}
      </div>
    );
  return (
    <AdminPage title="Roadmap" quietTitle lede={<Skeleton width={320} height={20} style={{ display: "inline-block", verticalAlign: "middle" }} />}>
      <div aria-busy="true" aria-label="Loading the roadmap">
        {body}
      </div>
    </AdminPage>
  );
}
