"use client";

import type { ReactNode } from "react";
import { Icon, type IconName } from "../ui/Icon";
import { Deco } from "../ui/Shapes";
import { StateIcon, STATE_WORD, stateTone, type State } from "./bits";
import p from "./Preview.module.css";
import s from "./StatusPane.module.css";

export type PaneRow = {
  key: string;
  /** This row is the current step's. */
  current: boolean;
  icon: IconName;
  title: string;
  state: State;
  detail: ReactNode;
  word?: string;
};

/** "Your instance so far": the right pane on the server, owner, email and extras steps. */
export function StatusPane({
  host,
  https,
  title,
  mark,
  chips,
  rows,
}: {
  host: string;
  https: boolean;
  title: string;
  mark: ReactNode;
  chips: { icon: IconName; label: string }[];
  rows: PaneRow[];
}) {
  return (
    <div className={p.stage}>
      <div className={p.bar}>
        <span className={p.url}>
          <Icon name={https ? "lock" : "language"} />
          <span>{host}</span>
        </span>
        <span className={p.live}>
          <i />
          Server running
        </span>
        <span className={p.spacer} />
      </div>
      <div className={s.vp} role="region" aria-label="Your instance so far" tabIndex={0}>
        <div className={s.stp} data-bs>
          <div className={s.hero}>
            <Deco shape={["cookie12", "burst12"]} className={s.deco} />
            <Deco shape={["clover4", "cookie4"]} className={s.deco2} />
            <div className={s.id}>
              <span className={s.mk}>{mark}</span>
              <div>
                <h2>{title}</h2>
                <p>{host}</p>
              </div>
            </div>
            <div className={s.meta}>
              {chips.map((c) => (
                <span key={c.label}>
                  <Icon name={c.icon} />
                  {c.label}
                </span>
              ))}
            </div>
          </div>
          <ul className={s.list} aria-label="Setup so far">
            {rows.map((r) => {
              const now = r.current && (r.state === "todo" || r.state === "lock" || r.state === "off");
              const tone = stateTone(r.state);
              const symbol = r.state === "ok" || r.state === "todo" || r.state === "off" ? r.icon : undefined;
              return (
                <li key={r.key} className={`${s.r} ${r.current ? s.cur : ""}`}>
                  <StateIcon state={r.state} icon={symbol} />
                  <div className={s.t}>
                    <b>{r.title}</b>
                    <small>{r.detail}</small>
                  </div>
                  <span
                    className={[s.chip, now ? s.now : r.state === "err" ? s.err : tone ? s.tone : ""].filter(Boolean).join(" ")}
                    data-tone={now ? undefined : tone}
                  >
                    {now ? "Now" : (r.word ?? STATE_WORD[r.state])}
                  </span>
                </li>
              );
            })}
          </ul>
          <p className={s.foot}>
            <Icon name="monitor_heart" />
            Come back to this any time at /admin/health
          </p>
        </div>
      </div>
    </div>
  );
}

export const paneDot = (cls = s.dot) => <span className={cls} />;
export { s as statusStyles };
