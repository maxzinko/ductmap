"use client";

import { useEffect, useLayoutEffect, useSyncExternalStore } from "react";
import { applyTheme, readMode, resolvedTheme, THEME_KEY, toggleTheme } from "@/lib/theme";
import { iconButtonClass } from "../ui/Button";
import { Icon } from "../ui/Icon";
import styles from "./Header.module.css";

function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => observer.disconnect();
}
const getTheme = () => document.documentElement.getAttribute("data-theme") ?? "light";
const getServerTheme = () => "light";

/**
 * Light / dark switch in the top bar. Shift+D toggles it too, unless `shortcut` is false: a page with two switches
 * (the site's top bar and its phone menu) lets one listen, or the two would cancel out. The icon follows the theme in
 * CSS, so it never flashes.
 */
export function ThemeToggle({ shortcut = true }: { shortcut?: boolean }) {
  const theme = useSyncExternalStore(subscribe, getTheme, getServerTheme);

  // In development React's Strict Mode remount resets <html>'s attributes; put them back before paint.
  useLayoutEffect(() => {
    if (document.documentElement.getAttribute("data-theme") !== resolvedTheme()) applyTheme(readMode());
  }, []);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onSystem = () => readMode() === "system" && applyTheme("system", true);
    const onStorage = (e: StorageEvent) => e.key === THEME_KEY && applyTheme(readMode(), true);
    const onKey = (e: KeyboardEvent) => {
      const a = document.activeElement as HTMLElement | null;
      const typing = a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName));
      if (e.key === "D" && e.shiftKey && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        toggleTheme();
      }
    };
    mq.addEventListener("change", onSystem);
    window.addEventListener("storage", onStorage);
    if (shortcut) document.addEventListener("keydown", onKey);
    return () => {
      mq.removeEventListener("change", onSystem);
      window.removeEventListener("storage", onStorage);
      document.removeEventListener("keydown", onKey);
    };
  }, [shortcut]);

  return (
    <button
      type="button"
      className={iconButtonClass(styles.theme)}
      aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
      onClick={() => toggleTheme()}
    >
      <Icon name="dark_mode" className={styles.moon} />
      <Icon name="light_mode" className={styles.sun} />
    </button>
  );
}
