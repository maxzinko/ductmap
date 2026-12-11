"use client";

import { createContext, use, useCallback, useId, useRef, useState, type ReactNode } from "react";
import type { ShapeName } from "@/lib/shapes";
import type { Tone } from "@/lib/view";
import { Button } from "./Button";
import { Dialog } from "./Dialog";
import { Icon, type IconName } from "./Icon";
import { Deco } from "./Shapes";
import styles from "./ConfirmDialog.module.css";

export type ConfirmOptions = {
  title: ReactNode;
  /** A sentence or two under the title (what happens, who hears about it). */
  body?: ReactNode;
  /** More under the hero: a list of what goes, a field. */
  details?: ReactNode;
  confirmLabel: string;
  confirmIcon?: IconName;
  cancelLabel?: string;
  /** Delete and the like: an error-coloured hero and a red confirm button. */
  destructive?: boolean;
  /** The hero's tonal palette when it isn't destructive. Default violet. */
  tone?: Tone;
};

/**
 * "Are you sure?" on top of ui/Dialog (prototypes 33, 34): a tonal hero with the title and body, optional details,
 * then Cancel and the confirm button (in the hero's palette, or red when destructive). Focus starts on Cancel;
 * Escape, the scrim and Cancel call `onClose`.
 *
 *   <ConfirmDialog
 *     open={open}
 *     onClose={() => setOpen(false)}
 *     title="Delete “Dark mode”?"
 *     body="Its 88 votes go with it. This can’t be undone."
 *     confirmLabel="Delete"
 *     confirmIcon="delete"
 *     destructive
 *     onConfirm={async () => { await remove(); setOpen(false); }}
 *   />
 *
 * `onConfirm` may return a promise: the button stays disabled until it settles. Close the dialog yourself when done.
 * For a one-off question, `useConfirm()` is shorter.
 */
export function ConfirmDialog({
  open,
  onClose,
  onClosed,
  onConfirm,
  title,
  body,
  details,
  confirmLabel,
  confirmIcon,
  cancelLabel = "Cancel",
  destructive,
  tone = "violet",
}: ConfirmOptions & {
  open: boolean;
  onClose: () => void;
  /** After the closing animation (unmount state here). */
  onClosed?: () => void;
  onConfirm: () => unknown;
}) {
  const titleId = useId();
  const [busy, setBusy] = useState(false);

  return (
    <Dialog open={open} onClose={onClose} onClosed={onClosed} labelledBy={titleId} className={styles.modal}>
      <div
        className={`${styles.hero} ${destructive ? styles.danger : ""}`}
        data-tone={destructive ? undefined : tone}
        data-morph={destructive ? undefined : ""}
      >
        {!destructive && <Deco shape={DECO[tone]} className={styles.deco} />}
        <h2 id={titleId}>{title}</h2>
        {body && <div className={styles.text}>{body}</div>}
      </div>
      {details && <div className={styles.body}>{details}</div>}
      <div className={styles.foot}>
        <Button variant="text" onClick={onClose}>
          {cancelLabel}
        </Button>
        <Button
          variant={destructive ? "danger" : "strong"}
          data-tone={destructive ? undefined : tone}
          disabled={busy}
          aria-busy={busy || undefined}
          onClick={async () => {
            setBusy(true);
            try {
              await onConfirm();
            } finally {
              setBusy(false);
            }
          }}
        >
          {confirmIcon && <Icon name={confirmIcon} />}
          {confirmLabel}
        </Button>
      </div>
    </Dialog>
  );
}

const DECO: Record<Tone, [ShapeName, ShapeName]> = {
  gray: ["cookie9", "flower"],
  violet: ["cookie12", "burst12"],
  blue: ["cookie9", "flower"],
  cyan: ["flower", "clover8"],
  green: ["cookie12", "burst12"],
  amber: ["sunny", "verysunny"],
  orange: ["sunny", "verysunny"],
  pink: ["flower", "clover8"],
};

type Ask = (options: ConfirmOptions) => Promise<boolean>;
const ConfirmContext = createContext<Ask | null>(null);

/**
 * Ask and await the answer; the admin layout mounts the provider.
 *
 *   const confirm = useConfirm();
 *   if (!(await confirm({ title: "Delete this post?", confirmLabel: "Delete", destructive: true }))) return;
 */
export function useConfirm(): Ask {
  const ctx = use(ConfirmContext);
  if (!ctx) throw new Error("useConfirm needs a <ConfirmProvider> above it.");
  return ctx;
}

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [ask, setAsk] = useState<ConfirmOptions | null>(null);
  const [open, setOpen] = useState(false);
  const answer = useRef<((ok: boolean) => void) | null>(null);

  const settle = (ok: boolean) => {
    answer.current?.(ok);
    answer.current = null;
    setOpen(false);
  };
  // Runs only once a close has finished (a new question reopening it cancels the close), so clearing is safe.
  const clear = useCallback(() => setAsk(null), []);
  const confirm = useCallback<Ask>(
    (options) =>
      new Promise<boolean>((resolve) => {
        answer.current?.(false); // a second question replaces the first
        answer.current = resolve;
        setAsk(options);
        setOpen(true);
      }),
    [],
  );

  return (
    <ConfirmContext value={confirm}>
      {children}
      {ask && (
        <ConfirmDialog
          {...ask}
          open={open}
          onClose={() => settle(false)}
          onClosed={clear}
          onConfirm={() => settle(true)}
        />
      )}
    </ConfirmContext>
  );
}
