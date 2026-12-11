"use client";

import Link from "next/link";
import { useSelectedLayoutSegment } from "next/navigation";
import { useState } from "react";
import type { Section } from "@/lib/view";
import { Icon, type IconName } from "../ui/Icon";
import { PieceLayers, segmentedStyles as s } from "../ui/Segmented";

const TABS: { section: Section; href: string; label: string; icon: IconName }[] = [
  { section: "roadmap", href: "/", label: "Roadmap", icon: "view_kanban" },
  { section: "requests", href: "/requests", label: "Requests", icon: "lightbulb" },
  { section: "changelog", href: "/changelog", label: "Changelog", icon: "new_releases" },
];

/** The section a route segment belongs to; none for anything else (the board's 404). */
function sectionOf(segment: string | null): Section | null {
  if (segment === null || segment === "__PAGE__") return "roadmap";
  return segment === "requests" || segment === "changelog" ? segment : null;
}

/**
 * The three sections as a segmented track of links. It lives in the shared layout, so it stays mounted across route
 * changes and the selected piece morphs from one tab to the next. The tab you click turns on straight away; the
 * route catches up.
 */
export function NavTabs({ sections, className }: { sections: Record<Section, boolean>; className?: string }) {
  const current = sectionOf(useSelectedLayoutSegment());
  const [pending, setPending] = useState<{ to: Section; from: Section | null } | null>(null);
  const active = pending && pending.from === current ? pending.to : current;
  const tabs = TABS.filter((t) => sections[t.section]);
  if (tabs.length < 2) return null;

  return (
    <nav className={`${s.tabs} ${s.sg} ${className ?? ""}`} aria-label="Sections">
      {tabs.map((t) => {
        const on = t.section === active;
        return (
          <Link
            key={t.section}
            href={t.href}
            className={`${s.piece} ${s.tab} ${on ? s.on : ""}`}
            aria-current={t.section === current ? "page" : undefined}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
              if (t.section !== current) setPending({ to: t.section, from: current });
            }}
          >
            <PieceLayers>
              <Icon name={t.icon} fill="auto" />
              <span>{t.label}</span>
            </PieceLayers>
          </Link>
        );
      })}
    </nav>
  );
}
