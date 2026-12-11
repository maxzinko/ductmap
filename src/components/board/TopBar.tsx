"use client";

import { useEffect, useRef, type ReactNode } from "react";
import styles from "./Header.module.css";

/** The sticky top app bar. It takes the container colour once content scrolls under it. */
export function TopBar({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const sync = () => el.toggleAttribute("data-scrolled", window.scrollY > 4);
    sync();
    window.addEventListener("scroll", sync, { passive: true });
    return () => window.removeEventListener("scroll", sync);
  }, []);
  return (
    <header ref={ref} className={styles.top}>
      {children}
    </header>
  );
}
