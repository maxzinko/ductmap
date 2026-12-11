"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** Seconds left on the resend cooldown, ticking down once a second. `start(n)` restarts it. */
export function useCooldown(initial: number) {
  const [left, setLeft] = useState(initial);
  const [run, setRun] = useState(0);
  const until = useRef(0);

  useEffect(() => {
    // The server said how long; count from when this page got it.
    if (!until.current) until.current = Date.now() + initial * 1000;
    const t = setInterval(() => {
      const l = Math.max(0, Math.ceil((until.current - Date.now()) / 1000));
      setLeft(l);
      if (!l) clearInterval(t);
    }, 1000);
    return () => clearInterval(t);
  }, [initial, run]);

  const start = useCallback((seconds: number) => {
    until.current = Date.now() + seconds * 1000;
    setLeft(seconds);
    setRun((r) => r + 1);
  }, []);

  return { left, start };
}

export const cooldownText = (left: number) =>
  left ? `Send again in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : "Send it again";
