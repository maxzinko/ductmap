"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import styles from "./ViewEnter.module.css";

let firstPage = true;

/** A page fades up when you switch sections, but not on the first page load. */
export function ViewEnter({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (firstPage) {
      firstPage = false;
      return;
    }
    ref.current?.classList.add(styles.enter);
  }, []);
  return <div ref={ref}>{children}</div>;
}
