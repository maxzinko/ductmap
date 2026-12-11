"use client";

import { createContext, use } from "react";
import type { AdminArea, AdminItem, AdminStatus, RoadmapData, Target } from "./model";

export type MoveOptions = { index?: number | null; target?: Target };

/** What the views need from the screen: the board's statuses and areas, and the changes they can start. */
export type RoadmapApi = {
  data: RoadmapData;
  statusById: Map<string, AdminStatus>;
  areaById: Map<string, AdminArea>;
  /** Active items per status, in order (the whole board, not just what the filter shows). */
  column: (statusId: string) => AdminItem[];
  /** A drop or a status menu pick. Moves that email voters ask first. */
  move: (item: AdminItem, statusId: string, opts?: MoveOptions) => void;
  /** Up or down one place in its status (the keyboard alternative to dragging). */
  nudge: (item: AdminItem, delta: -1 | 1) => void;
  edit: (id: string) => void;
  archive: (item: AdminItem) => void;
  restore: (item: AdminItem) => void;
  remove: (item: AdminItem) => void;
  quickAdd: (statusId: string, raw: string) => boolean;
  /** The item that just arrived somewhere (it settles in with a small animation). */
  arrived: string | null;
};

export const RoadmapContext = createContext<RoadmapApi | null>(null);

export function useRoadmap(): RoadmapApi {
  const ctx = use(RoadmapContext);
  if (!ctx) throw new Error("useRoadmap needs the RoadmapScreen above it.");
  return ctx;
}
