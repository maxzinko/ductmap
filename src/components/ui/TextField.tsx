import type { ComponentProps } from "react";
import styles from "./TextField.module.css";

type Common = { label: string; onFill?: boolean; className?: string };

/** M3 outlined text field with a floating label. `onFill` adapts it to sit on a tonal block. */
export function TextField({ label, onFill, className, ...input }: Common & ComponentProps<"input">) {
  return (
    <label className={[styles.tf, onFill && styles.fill, className].filter(Boolean).join(" ")}>
      <input placeholder=" " {...input} />
      <span className={styles.l}>{label}</span>
    </label>
  );
}

export function TextArea({ label, onFill, className, ...input }: Common & ComponentProps<"textarea">) {
  return (
    <label className={[styles.tf, onFill && styles.fill, className].filter(Boolean).join(" ")}>
      <textarea placeholder=" " {...input} />
      <span className={styles.l}>{label}</span>
    </label>
  );
}
