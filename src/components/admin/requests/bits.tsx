import type { CSSProperties } from "react";
import { shapePath } from "@/lib/shapes";
import { Icon } from "../../ui/Icon";
import { STATUS_META, type TriageStatus } from "./types";
import s from "./Triage.module.css";

/** Request status glyphs: dashed ring (waiting for approval), open ring, half ring, check, cross, merge. */
export function RequestGlyph({ status, size = 16, className }: { status: TriageStatus; size?: number; className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {status === "pending" && <circle cx="12" cy="12" r="8" strokeDasharray="1.6 3.4" />}
      {status === "new" && <circle cx="12" cy="12" r="8" />}
      {status === "review" && (
        <>
          <circle cx="12" cy="12" r="8" />
          <path d="M12 7a5 5 0 0 1 0 10z" fill="currentColor" stroke="none" />
        </>
      )}
      {status === "accepted" && <path d="M5 12.5 10 17 19 7.5" />}
      {status === "declined" && <path d="M7 7l10 10M17 7 7 17" />}
      {status === "merged" && <path d="M7 4v4c0 3.5 5 4.5 5 9v3M17 4v4c0 3.5-5 4.5-5 9" />}
    </svg>
  );
}

/** A request's status as a chip in its own palette; `onFill` for a chip on a tonal block. */
export function StatusPill({ status, small, onFill }: { status: TriageStatus; small?: boolean; onFill?: boolean }) {
  const m = STATUS_META[status];
  return (
    <span className={[s.schip, small && s.schipSm, onFill && s.onFill].filter(Boolean).join(" ")} data-tone={onFill ? undefined : m.tone}>
      <RequestGlyph status={status} size={14} className={s.rs} />
      <span>{m.label}</span>
    </span>
  );
}

export function DupChip() {
  return (
    <span className={s.dupc}>
      <Icon name="call_merge" size={16} />
      <span>Possible duplicate</span>
    </span>
  );
}

export function BugChip({ onFill }: { onFill?: boolean }) {
  return (
    <span className={`${s.bug} ${onFill ? s.bugLg : ""}`}>
      <Icon name="bug_report" fill size={16} />
      <span>Bug</span>
    </span>
  );
}

/** Inbox zero: a cookie with a check, a sun, a pill and a flower that pop in one after another. */
export function ZeroArt() {
  const P = (name: Parameters<typeof shapePath>[0], cx: number, cy: number, r: number, cls: string, to: Parameters<typeof shapePath>[0]) => (
    <path className={`${cls} ${s.mm}`} d={shapePath(name, cx, cy, r)} style={{ "--d2": `path('${shapePath(to, cx, cy, r)}')` } as CSSProperties} />
  );
  return (
    <svg className={s.zeroArt} viewBox="0 0 320 200" aria-hidden="true">
      <g style={{ "--i": 0 } as CSSProperties}>{P("sunny", 92, 120, 64, s.zb, "verysunny")}</g>
      <g style={{ "--i": 1 } as CSSProperties}>
        <rect className={s.ze} x="212" y="134" width="90" height="34" rx="17" />
      </g>
      <g style={{ "--i": 2 } as CSSProperties}>{P("cookie12", 168, 96, 76, s.za, "burst12")}</g>
      <g style={{ "--i": 3 } as CSSProperties}>
        <circle className={s.zd} cx="268" cy="50" r="18" />
      </g>
      <g style={{ "--i": 4 } as CSSProperties}>{P("flower", 46, 40, 20, s.ze, "clover8")}</g>
      <path className={s.zk} d="M134 98l24 24 44-46" />
    </svg>
  );
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
