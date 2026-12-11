"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useSelectedLayoutSegment } from "next/navigation";
import { Icon, type IconName } from "../ui/Icon";
import { PieceLayers, segmentedStyles as sg } from "../ui/Segmented";
import s from "./Shell.module.css";

export type AdminSection = "requests" | "roadmap" | "changelog" | "settings";

const TABS: { section: AdminSection; label: string; icon: IconName }[] = [
  { section: "requests", label: "Requests", icon: "inbox" },
  { section: "roadmap", label: "Roadmap", icon: "view_kanban" },
  { section: "changelog", label: "Changelog", icon: "new_releases" },
  { section: "settings", label: "Settings", icon: "settings" },
];

const isSection = (seg: string | null): seg is AdminSection => TABS.some((t) => t.section === seg);

/**
 * The admin's sections as links on a segmented track (prototype 30's top bar). The selected one comes from the URL,
 * and the tab you click turns on at once (the route catches up), so the fill morphs across. `badge` sits on the
 * Requests tab (the layout streams the count in).
 *
 * Reading the URL is request data on dynamic routes (/admin/changelog/[id]), so the layout puts this in <Suspense>
 * with `AdminTabsStatic` as the fallback: the same tabs, none selected yet.
 */
export function AdminTabs({ badge }: { badge?: ReactNode }) {
  const segment = useSelectedLayoutSegment();
  return <Tabs current={isSection(segment) ? segment : null} badge={badge} />;
}

export function AdminTabsStatic() {
  return <Tabs current={null} />;
}

function Tabs({ current, badge }: { current: AdminSection | null; badge?: ReactNode }) {
  const [pending, setPending] = useState<{ to: AdminSection; from: AdminSection | null } | null>(null);
  const active = pending && pending.from === current ? pending.to : current;

  return (
    <nav className={`${sg.sg} ${s.tabs}`} aria-label="Admin sections">
      {TABS.map((t) => {
        const on = t.section === active;
        return (
          <Link
            key={t.section}
            href={`/admin/${t.section}`}
            className={`${sg.piece} ${s.tab} ${on ? `${sg.on} ${s.tabOn}` : ""}`}
            aria-current={t.section === current ? "page" : undefined}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
              if (t.section !== current) setPending({ to: t.section, from: current });
            }}
          >
            <PieceLayers>
              <Icon name={t.icon} fill="auto" />
              <span>{t.label}</span>
              {t.section === "requests" && <span className={s.badge}>{badge}</span>}
            </PieceLayers>
          </Link>
        );
      })}
    </nav>
  );
}
