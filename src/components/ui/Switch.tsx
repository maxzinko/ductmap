"use client";

import type { ComponentProps } from "react";
import { Icon } from "./Icon";
import styles from "./Switch.module.css";

/**
 * M3 switch with a check / close thumb.
 *
 *   <span id="dupL">Duplicate detection</span>
 *   <Switch checked={on} onChange={() => setOn(!on)} aria-labelledby="dupL" />
 *
 * `disabled` keeps it focusable (aria-disabled) but ignores presses. `locked` shows a lock on the thumb for a paid
 * feature; it still calls `onChange`, so the caller can open the upgrade popover instead of toggling.
 */
export function Switch({
  checked,
  onChange,
  disabled,
  locked,
  className,
  ...aria
}: {
  checked: boolean;
  onChange: () => void;
  disabled?: boolean;
  locked?: boolean;
  className?: string;
} & Pick<ComponentProps<"button">, "id" | "aria-labelledby" | "aria-describedby" | "aria-label">) {
  return (
    <button
      type="button"
      role="switch"
      className={[styles.switch, locked && styles.locked, className].filter(Boolean).join(" ")}
      aria-checked={checked}
      aria-disabled={disabled || undefined}
      onClick={() => !disabled && onChange()}
      {...aria}
    >
      <span className={styles.thumb}>
        <Icon name={locked ? "lock" : checked ? "check" : "close"} />
      </span>
    </button>
  );
}
