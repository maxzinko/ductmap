"use client";

import { useEffect, useRef, type ClipboardEvent, type KeyboardEvent } from "react";
import styles from "./Visitor.module.css";

export const EMPTY_CODE = ["", "", "", "", "", ""];

/**
 * Six boxes for the emailed code. Paste it anywhere (into a box or onto the page), or type it: each box moves on as
 * it fills, Backspace and the arrows move back and forth, and filling the last box sends it.
 */
export function CodeBoxes({
  digits,
  onDigits,
  onComplete,
  disabled,
  error,
  busy,
}: {
  digits: string[];
  onDigits: (d: string[]) => void;
  onComplete: (code: string) => void;
  disabled?: boolean;
  error?: boolean;
  busy?: boolean;
}) {
  const boxes = useRef<(HTMLInputElement | null)[]>([]);
  const focus = (i: number) => boxes.current[Math.max(0, Math.min(5, i))]?.focus();
  // The digits as of the last keystroke: fast typing and one-time-code autofill send several before React renders.
  const cur = useRef(digits);
  useEffect(() => {
    cur.current = digits;
  }, [digits]);
  const set = (next: string[]) => {
    cur.current = next;
    onDigits(next);
  };

  /** Digits in from box `from` on, the cursor after them; the last box sends the code. */
  function fill(from: number, typed: string) {
    const next = [...cur.current];
    let i = from;
    for (const d of typed) {
      if (i > 5) break;
      next[i++] = d;
    }
    set(next);
    focus(i);
    const code = next.join("");
    if (i === 6 && /^\d{6}$/.test(code)) onComplete(code);
  }

  function onChange(i: number, raw: string) {
    let d = raw.replace(/\D/g, "");
    const old = cur.current[i];
    if (!d) {
      const next = [...cur.current];
      next[i] = "";
      set(next);
      return;
    }
    // typed over a filled box (keyboards that send no key events): keep the new digit
    if (old && d.length === 2) d = d.startsWith(old) ? d.slice(1) : d[0];
    fill(d.length >= 6 ? 0 : i, d.length >= 6 ? d.slice(0, 6) : d);
  }

  function onKeyDown(i: number, e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Backspace" && !cur.current[i] && i > 0) {
      e.preventDefault();
      const next = [...cur.current];
      next[i - 1] = "";
      set(next);
      focus(i - 1);
    } else if (e.key === "ArrowLeft" && i > 0) {
      e.preventDefault();
      focus(i - 1);
    } else if (e.key === "ArrowRight" && i < 5) {
      e.preventDefault();
      focus(i + 1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const code = cur.current.join("");
      if (/^\d{6}$/.test(code)) onComplete(code);
    } else if (/^\d$/.test(e.key) && cur.current[i] && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      fill(i, e.key);
    }
  }

  function onPaste(i: number, e: ClipboardEvent<HTMLInputElement>) {
    e.preventDefault();
    const d = e.clipboardData.getData("text").replace(/\D/g, "");
    if (!d) return;
    if (d.length >= 6) fill(0, d.slice(0, 6));
    else fill(i, d);
  }

  // Paste anywhere, not only into a box.
  useEffect(() => {
    if (disabled) return;
    function onDocPaste(e: globalThis.ClipboardEvent) {
      const t = e.target as HTMLElement | null;
      if (t && (t.closest("input, textarea, [contenteditable]") || t.isContentEditable)) return;
      const d = (e.clipboardData?.getData("text") ?? "").replace(/\D/g, "");
      if (d.length < 6) return;
      e.preventDefault();
      fill(0, d.slice(0, 6));
    }
    document.addEventListener("paste", onDocPaste);
    return () => document.removeEventListener("paste", onDocPaste);
  });

  return (
    <div className={[styles.code, error && styles.err, busy && styles.busy].filter(Boolean).join(" ")} role="group" aria-label="6-digit code">
      {digits.map((d, i) => (
        <input
          key={i}
          ref={(el) => {
            boxes.current[i] = el;
          }}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          placeholder=" "
          aria-label={`Digit ${i + 1} of 6`}
          autoComplete={i === 0 ? "one-time-code" : "off"}
          value={d}
          disabled={disabled}
          onChange={(e) => onChange(i, e.target.value)}
          onKeyDown={(e) => onKeyDown(i, e)}
          onPaste={(e) => onPaste(i, e)}
          onFocus={(e) => {
            const el = e.currentTarget;
            setTimeout(() => el.select(), 0);
          }}
        />
      ))}
    </div>
  );
}
