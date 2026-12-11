"use client";

import { useEffect } from "react";

/**
 * The M3 press ripple: a wave from the pointer inside anything with a state layer (`.sl`). One listener for the page.
 * Segmented controls have no ripple: their selection motion is the press feedback.
 */
export function Ripples() {
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    function onDown(e: PointerEvent) {
      if (reduced.matches || e.button !== 0 || !(e.target instanceof Element)) return;
      const host = e.target.closest<HTMLElement>(".sl");
      if (!host || (host as HTMLButtonElement).disabled) return;
      const r = host.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      const d = 2 * Math.hypot(Math.max(x, r.width - x), Math.max(y, r.height - y));
      const wave = document.createElement("span");
      wave.className = "ripple";
      wave.setAttribute("aria-hidden", "true");
      wave.style.cssText = `width:${d}px;height:${d}px;left:${x - d / 2}px;top:${y - d / 2}px`;
      host.appendChild(wave);
      setTimeout(() => wave.remove(), 600);
    }
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, []);
  return null;
}
