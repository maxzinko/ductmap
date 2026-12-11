"use client";

import { useSyncExternalStore } from "react";
import { setThemeMode, type ThemeMode } from "@/lib/theme";
import { Icon, type IconName } from "@/components/ui/Icon";
import { PieceLayers, segmentedStyles as sg } from "@/components/ui/Segmented";
import s from "./Site.module.css";

const MODES: [ThemeMode, string, IconName][] = [
  ["system", "Auto", "contrast"],
  ["light", "Light", "light_mode"],
  ["dark", "Dark", "dark_mode"],
];

function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme-mode"] });
  return () => observer.disconnect();
}
const getMode = () => (document.documentElement.getAttribute("data-theme-mode") as ThemeMode | null) ?? "system";
const getServerMode = (): ThemeMode => "system";

/** Auto / Light / Dark in the footer: the visitor's choice, which the top bar's switch changes too. */
export function ThemeModeSwitch() {
  const mode = useSyncExternalStore(subscribe, getMode, getServerMode);
  return (
    <div className={`${sg.sg} ${sg.seg} ${s.themeSeg}`} role="group" aria-label="Theme">
      {MODES.map(([m, label, icon]) => (
        <button key={m} type="button" className={`${sg.piece} ${mode === m ? sg.on : ""}`} aria-pressed={mode === m} onClick={() => setThemeMode(m)}>
          <PieceLayers>
            <Icon name={icon} fill="auto" />
            {label}
          </PieceLayers>
        </button>
      ))}
    </div>
  );
}
