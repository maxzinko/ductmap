"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import styles from "./Detail.module.css";

/** What is showing the tip: a mouse over the chip (or the tip), keyboard focus, or a tap or click. */
type Shown = "hover" | "focus" | "tap" | null;

/**
 * A chip in a detail's hero that says what it means on hover, keyboard focus or tap: the status, type and area
 * chips are icons only, and the date chip's tip says when the item last changed. `label` is the full wording for
 * screen readers, so the tip itself is only for the eye. A tap toggles the tip; tapping elsewhere closes it, and
 * while it shows, the first Escape closes the tip instead of the dialog around it.
 */
export function TipChip({
  label,
  tip,
  align = "start",
  bug,
  children,
}: {
  label: string;
  tip: string;
  /** Which edge of the chip the tip lines up with: "end" for a chip near the hero's right side. */
  align?: "start" | "end";
  /** A bug's type chip keeps the error colours the board uses for bugs. */
  bug?: boolean;
  children: ReactNode;
}) {
  const [shown, setShown] = useState<Shown>(null);
  const wrap = useRef<HTMLSpanElement>(null);
  const tipRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!shown) return;
    const away = (e: PointerEvent) => !wrap.current?.contains(e.target as Node) && setShown(null);
    // Capture, on the document: the native <dialog> closes on Escape wherever focus is (a mouse click doesn't
    // focus a button in Safari), so the tip has to see the key first and keep the dialog from getting it.
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      setShown(null);
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc, true);
    };
  }, [shown]);

  // Flip the tip to the chip's other edge when the preferred one would put it past the hero's side (the hero
  // clips its overflow). It's measured, so it's set on the element rather than through state.
  useLayoutEffect(() => {
    const t = tipRef.current;
    if (!t) return;
    t.dataset.align = align;
    if (!shown) return;
    const h = wrap.current?.closest("[data-morph]")?.getBoundingClientRect();
    const r = t.getBoundingClientRect();
    if (!h) return;
    if (r.left < h.left + 8) t.dataset.align = "start";
    else if (r.right > h.right - 8) t.dataset.align = "end";
  }, [shown, align]);

  return (
    <span
      ref={wrap}
      className={styles.tipWrap}
      data-open={shown ? "" : undefined}
      onPointerEnter={(e) => e.pointerType === "mouse" && !shown && setShown("hover")}
      onPointerLeave={(e) => e.pointerType === "mouse" && shown === "hover" && setShown(null)}
    >
      <button
        type="button"
        className={styles.chip}
        data-bug={bug || undefined}
        aria-label={label}
        onClick={() => setShown(shown === "tap" ? null : "tap")}
        onFocus={(e) => !shown && e.currentTarget.matches(":focus-visible") && setShown("focus")}
        onBlur={() => setShown(null)}
      >
        {children}
      </button>
      <span ref={tipRef} className={styles.tip} data-align={align} aria-hidden="true">
        {tip}
      </span>
    </span>
  );
}
