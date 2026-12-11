"use client";

import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import styles from "./Snackbar.module.css";

export type SnackOptions = {
  message: string;
  /** One action, usually Undo. Pressing it hides the snackbar, then calls `onClick`. */
  action?: { label: string; onClick: () => void };
  /** How long it stays up, in ms. Default 4 s, or 7 s with an action. */
  duration?: number;
};

type Snackbar = { show: (s: SnackOptions) => void; hide: () => void };

const SnackbarContext = createContext<Snackbar | null>(null);

/**
 * Short messages after an action, one at a time, with an optional Undo (prototype 30). The admin layout mounts the
 * provider; any client component under it calls the hook:
 *
 *   const snack = useSnackbar();
 *   snack.show({ message: "Declined “Dark mode”. 12 voters get an email.", action: { label: "Undo", onClick: undo } });
 *
 * A new message replaces the current one. It hides on its own (the timer waits while the pointer or focus is on it),
 * and Escape inside it hides it. The bar is a polite live region (role="status"), so screen readers read each message.
 */
export function useSnackbar(): Snackbar {
  const ctx = use(SnackbarContext);
  if (!ctx) throw new Error("useSnackbar needs a <SnackbarProvider> above it.");
  return ctx;
}

/** `className`: extra class for the bar (the public board lifts it above the phone's Suggest button). */
export function SnackbarProvider({ className, children }: { className?: string; children: ReactNode }) {
  const [snack, setSnack] = useState<(SnackOptions & { id: number }) | null>(null);
  const [on, setOn] = useState(false);
  const [held, setHeld] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  const seq = useRef(0);

  const hide = useCallback(() => setOn(false), []);
  const show = useCallback((s: SnackOptions) => {
    setSnack({ ...s, id: ++seq.current });
    setOn(true);
    setHeld(false); // a hidden bar gets no pointerleave, so don't trust an old hold
  }, []);

  // A message replacing one that's still up pops in again, so the change is visible.
  useEffect(() => {
    if (!snack || snack.id === 1) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    bar.current?.animate([{ transform: "translateY(12px)", opacity: 0.4 }, { transform: "none", opacity: 1 }], {
      duration: 300,
      easing: "cubic-bezier(0.05, 0.7, 0.1, 1)",
    });
  }, [snack]);

  useEffect(() => {
    if (!on || held || !snack) return;
    const t = setTimeout(hide, snack.duration ?? (snack.action ? 7000 : 4000));
    return () => clearTimeout(t);
  }, [on, held, snack, hide]);

  const api = useMemo(() => ({ show, hide }), [show, hide]);

  return (
    <SnackbarContext value={api}>
      {children}
      <div
        ref={bar}
        className={`${styles.bar} ${on ? styles.show : ""} ${className ?? ""}`}
        role="status"
        aria-live="polite"
        onPointerEnter={() => setHeld(true)}
        onPointerLeave={() => setHeld(false)}
        onFocus={() => setHeld(true)}
        onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setHeld(false)}
        onKeyDown={(e) => e.key === "Escape" && hide()}
      >
        {snack && (
          <>
            <span className={styles.msg}>{snack.message}</span>
            {snack.action && (
              <button
                type="button"
                className={`${styles.act} sl`}
                tabIndex={on ? undefined : -1}
                aria-hidden={on ? undefined : true}
                onClick={() => {
                  const run = snack.action!.onClick;
                  hide();
                  run();
                }}
              >
                {snack.action.label}
              </button>
            )}
          </>
        )}
      </div>
    </SnackbarContext>
  );
}
