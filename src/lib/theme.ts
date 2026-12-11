/**
 * The visitor's theme: "system" (default), "light" or "dark", kept in localStorage per board host.
 *
 * <html data-theme> always holds the resolved theme (light | dark); <html data-theme-mode> the choice.
 * THEME_SCRIPT runs inline in <head> before first paint (see app/layout.tsx), so a dark-mode visitor never sees a
 * light flash. The server always renders data-theme="light"; the script corrects it during HTML parsing.
 */
export type ThemeMode = "system" | "light" | "dark";

export const THEME_KEY = "ductmap-theme";

/** Kept tiny and dependency-free: it's inlined into every page. Mirrors applyTheme() below. */
export const THEME_SCRIPT = `(function(){try{var m=localStorage.getItem("${THEME_KEY}");if(m!=="light"&&m!=="dark")m="system";var d=m==="dark"||(m==="system"&&matchMedia("(prefers-color-scheme: dark)").matches);var r=document.documentElement;r.setAttribute("data-theme",d?"dark":"light");r.setAttribute("data-theme-mode",m);r.style.colorScheme=d?"dark":"light"}catch(e){}})()`;

export function readMode(): ThemeMode {
  try {
    const m = localStorage.getItem(THEME_KEY);
    return m === "light" || m === "dark" ? m : "system";
  } catch {
    return "system";
  }
}

export const systemTheme = (): "light" | "dark" => (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");

export function resolvedTheme(mode = readMode()): "light" | "dark" {
  return mode === "system" ? systemTheme() : mode;
}

/** Set the attributes on <html>. `animate` crossfades colours, as a visitor's own switch should. */
export function applyTheme(mode: ThemeMode, animate = false) {
  const root = document.documentElement;
  const theme = resolvedTheme(mode);
  if (animate && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    root.classList.add("theme-transition");
    window.setTimeout(() => root.classList.remove("theme-transition"), 260);
  }
  root.setAttribute("data-theme", theme);
  root.setAttribute("data-theme-mode", mode);
  root.style.colorScheme = theme;
}

/**
 * The toggle flips between light and dark. Picking the theme the system already uses goes back to "system", so
 * the page follows the device again; picking the other one is remembered.
 */
export function toggleTheme(): ThemeMode {
  const next = resolvedTheme() === "dark" ? "light" : "dark";
  const mode: ThemeMode = next === systemTheme() ? "system" : next;
  setThemeMode(mode);
  return mode;
}

/** Remember a choice ("system" forgets it) and apply it, crossfading (the Auto / Light / Dark switch). */
export function setThemeMode(mode: ThemeMode) {
  try {
    if (mode === "system") localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, mode);
  } catch {}
  applyTheme(mode, true);
}
