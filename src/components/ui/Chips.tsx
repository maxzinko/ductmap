import type { ComponentProps } from "react";
import { REQUEST_STATUS, type RequestStatus, type StatusView } from "@/lib/view";
import { Icon } from "./Icon";
import { RequestGlyph, StatusGlyph } from "./StatusGlyph";
import styles from "./Chips.module.css";

type ChipLook = { onFill?: boolean; small?: boolean };
const chipClass = ({ onFill, small }: ChipLook, extra?: string) =>
  [styles.schip, onFill && styles.onFill, small && styles.small, extra].filter(Boolean).join(" ");

/** A roadmap status: its glyph and name in its own tonal palette. */
export function StatusChip({ status, ...look }: { status: Pick<StatusView, "kind" | "label" | "tone"> } & ChipLook) {
  return (
    <span className={chipClass(look)} data-tone={status.tone}>
      <StatusGlyph kind={status.kind} className={styles.glyph} />
      <span>{status.label}</span>
    </span>
  );
}

/** A request status (Open, Under review, Accepted, Not for now). */
export function RequestChip({ status, ...look }: { status: RequestStatus } & ChipLook) {
  const s = REQUEST_STATUS[status];
  return (
    <span className={chipClass(look)} data-tone={look.onFill ? undefined : s.tone}>
      <RequestGlyph status={status} size={14} className={styles.glyph} />
      <span>{s.label}</span>
    </span>
  );
}

/** A visitor's own request that the team hasn't approved yet (only its author sees it). */
export function WaitingChip(look: ChipLook) {
  return (
    <span className={chipClass(look)} data-tone="amber">
      <Icon name="hourglass_empty" size={14} className={styles.glyph} />
      <span>Waiting for approval</span>
    </span>
  );
}

/** Feature or bug. `pill` is the filled version used in dialog heroes. */
export function TypeChip({ type, pill }: { type: "feature" | "bug"; pill?: boolean }) {
  const bug = type === "bug";
  return (
    <span className={[styles.tchip, bug && styles.bug, pill && styles.pill].filter(Boolean).join(" ")}>
      <Icon name={bug ? "bug_report" : "auto_awesome"} fill={bug} size={16} />
      <span>{bug ? "Bug" : "Feature"}</span>
    </span>
  );
}

/** A status chip that is also a button (links to a roadmap item). */
export function StatusChipButton({
  status,
  label,
  arrow = "chevron_right",
  className,
  ...props
}: ComponentProps<"button"> & { status: Pick<StatusView, "kind" | "tone">; label: string; arrow?: "chevron_right" | "arrow_forward" }) {
  return (
    <button type="button" className={chipClass({}, `${styles.btn} sl ${className ?? ""}`)} data-tone={status.tone} {...props}>
      <StatusGlyph kind={status.kind} className={styles.glyph} />
      <span>{label}</span>
      <Icon name={arrow} size={16} className={styles.arr} />
    </button>
  );
}
