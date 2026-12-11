"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import s from "./Snackbar.module.css";

/** An M3 snackbar for one short message at a time. `show` replaces whatever is up. */
export function useSnackbar() {
  const [msg, setMsg] = useState<{ text: string; on: boolean }>({ text: "", on: false });
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const show = useCallback((text: string) => {
    setMsg({ text, on: true });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setMsg((m) => ({ ...m, on: false })), 3200);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  const node = (
    <div className={`${s.bar} ${msg.on ? s.show : ""}`} role="status" aria-live="polite">
      <span className={s.msg}>{msg.text}</span>
    </div>
  );
  return { show, node };
}
