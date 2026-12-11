"use client";

import { useCallback, useSyncExternalStore } from "react";

export type RoadmapViewName = "blocks" | "list" | "timeline";

/** Remembered per browser. The page works without storage (private windows): it just starts on Blocks. */
const KEY = "ductmap-roadmap-view";
const EVENT = "ductmap:roadmap-view";
const VIEWS: RoadmapViewName[] = ["blocks", "list", "timeline"];

function read(): RoadmapViewName {
  try {
    const v = localStorage.getItem(KEY);
    return VIEWS.includes(v as RoadmapViewName) ? (v as RoadmapViewName) : "blocks";
  } catch {
    return "blocks";
  }
}

let memory: RoadmapViewName | null = null;

function subscribe(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener(EVENT, cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener(EVENT, cb);
  };
}

/** The Blocks / List / Timeline choice. The server renders Blocks; the browser switches to the saved one. */
export function useRoadmapView(): [RoadmapViewName, (v: RoadmapViewName) => void] {
  const view = useSyncExternalStore(
    subscribe,
    () => memory ?? read(),
    () => "blocks" as const,
  );
  const set = useCallback((v: RoadmapViewName) => {
    memory = v;
    try {
      localStorage.setItem(KEY, v);
    } catch {
      // no storage: the choice lasts until the page reloads
    }
    window.dispatchEvent(new Event(EVENT));
  }, []);
  return [view, set];
}
