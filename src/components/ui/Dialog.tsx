"use client";

import { useEffect, useRef, type ReactNode } from "react";
import styles from "./Dialog.module.css";

/**
 * A modal dialog on the native <dialog> element: focus is trapped and the page is inert while it's open.
 * It scales in on a spring, Escape and the scrim close it, and focus returns to whatever opened it.
 * The parent keeps the content mounted until `onClosed`, so it can animate out.
 */
export function Dialog({
  open,
  onClose,
  onClosed,
  labelledBy,
  className,
  children,
}: {
  open: boolean;
  onClose: () => void;
  onClosed?: () => void;
  labelledBy: string;
  /** Extra class for the panel, e.g. to make it wider. */
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(null);

  // A page you navigate away from stays mounted but hidden (React Activity), and its effects are cleaned up. A
  // modal <dialog> would stay in the top layer and leave the next page inert, so close it; the effect below opens
  // it again if the page comes back with `open` still true.
  useEffect(() => {
    const d = ref.current;
    return () => d?.close();
  }, []);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open) {
      if (!d.open) {
        opener.current = document.activeElement;
        d.showModal();
        void d.offsetWidth;
      }
      d.dataset.open = "";
      return;
    }
    if (!d.open) return;
    delete d.dataset.open;
    const t = setTimeout(() => {
      d.close();
      const back = opener.current;
      if (back instanceof HTMLElement && back.isConnected) back.focus({ preventScroll: true });
      onClosed?.();
    }, 220);
    return () => clearTimeout(t);
  }, [open, onClosed]);

  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      aria-labelledby={labelledBy}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onKeyDown={(e) => {
        // Keep Tab inside the dialog (the native one lets it wander off to the browser's toolbar).
        if (e.key !== "Tab") return;
        const focusable = [...e.currentTarget.querySelectorAll<HTMLElement>("button:not([disabled]), input, textarea, a[href], [tabindex]:not([tabindex='-1'])")].filter(
          (el) => el.offsetParent !== null,
        );
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (!first) return;
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }}
    >
      <div className={styles.scrim} onClick={onClose} />
      <div className={className ? `${styles.modal} ${className}` : styles.modal}>{children}</div>
    </dialog>
  );
}
