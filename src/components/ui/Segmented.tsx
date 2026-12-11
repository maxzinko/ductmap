"use client";

import type { ReactNode } from "react";
import styles from "./Segmented.module.css";

export { styles as segmentedStyles };

/**
 * The inside of one segmented piece, layered: the selected fill (its own corners, so they can morph), the state
 * layer, and the content row. Shared by buttons here and by the nav tabs' links.
 */
export function PieceLayers({ children }: { children: ReactNode }) {
  return (
    <>
      <span className={styles.fill} aria-hidden="true" />
      <span className={styles.layer} aria-hidden="true" />
      <span className={styles.label}>{children}</span>
    </>
  );
}

export type SegmentedOption<T extends string> = { value: T; label: string; count?: number };

/**
 * M3 segmented control, "Track" look with "Smooth morph" motion: one rounded track, equal pieces, the selected one a
 * secondary-container pill. No check mark: the filled piece shows the selection. The DOM stays put and only the
 * selected class changes, so the morph is never cut short.
 */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  className,
}: {
  label: string;
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <div className={`${styles.sg} ${styles.seg} ${className ?? ""}`} role="group" aria-label={label}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button key={o.value} type="button" className={`${styles.piece} ${on ? styles.on : ""}`} aria-pressed={on} onClick={() => onChange(o.value)}>
            <PieceLayers>
              <span>{o.label}</span>
              {o.count !== undefined && (
                <span className={styles.n}>
                  <span className="sr">, </span>
                  {o.count}
                </span>
              )}
            </PieceLayers>
          </button>
        );
      })}
    </div>
  );
}
