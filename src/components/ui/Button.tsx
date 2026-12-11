import type { ComponentProps } from "react";
import styles from "./Button.module.css";

export type ButtonVariant = "filled" | "tonal" | "outlined" | "text" | "strong" | "soft" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

/** Class names for an M3 button, so links can look like buttons too. */
export function buttonClass(variant: ButtonVariant = "tonal", size: ButtonSize = "md", extra?: string) {
  return [styles.btn, styles[variant], size !== "md" && styles[size], "sl", extra].filter(Boolean).join(" ");
}

export function iconButtonClass(extra?: string) {
  return [styles.iconBtn, "sl", extra].filter(Boolean).join(" ");
}

/**
 * M3 buttons: filled / tonal / outlined / text, plus strong and soft ones that take the surrounding tonal palette, and
 * danger (filled in the error colour) for a destructive confirm.
 */
export function Button({
  variant = "tonal",
  size = "md",
  className,
  type = "button",
  ...props
}: ComponentProps<"button"> & { variant?: ButtonVariant; size?: ButtonSize }) {
  return <button type={type} className={buttonClass(variant, size, className)} {...props} />;
}
