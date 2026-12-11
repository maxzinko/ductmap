"use client";

import { useState } from "react";
import styles from "./Badge.module.css";

export { styles as badgeStyles };

/**
 * A count pill. `filled` (primary) says "this needs you", like the count on the Requests tab; `tonal` is the quiet
 * one for filter counts and takes the surrounding text colour. It bumps when the count changes.
 *
 *   <Badge count={15} label="new" />            // reads ", 15 new"
 *   <Badge count={3} variant="tonal" />
 *
 * `label` is for screen readers only; a zero count still renders (hide it yourself if 0 means "nothing to show").
 */
export function Badge({
  count,
  variant = "filled",
  label,
  className,
}: {
  count: number;
  variant?: "filled" | "tonal";
  label?: string;
  className?: string;
}) {
  // A new count remounts the pill (key), which replays the bump; the first render doesn't bump.
  const [seen, setSeen] = useState(count);
  const [bump, setBump] = useState(0);
  if (seen !== count) {
    setSeen(count);
    setBump(bump + 1);
  }

  return (
    <span
      key={bump}
      className={[styles.badge, styles[variant], bump > 0 && styles.bump, className].filter(Boolean).join(" ")}
    >
      <span className="sr">, </span>
      {count}
      {label && <span className="sr"> {label}</span>}
    </span>
  );
}
