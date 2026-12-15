"use client";

import Link from "next/link";
import { useState } from "react";
import { KIND_SHAPE } from "@/lib/shapes";
import type { ItemView, StatusView } from "@/lib/view";
import { buttonClass } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { useLocalDate } from "../ui/LocalDate";
import { Deco } from "../ui/Shapes";
import { StatusGlyph } from "../ui/StatusGlyph";
import { ItemCard } from "./ItemCard";
import styles from "./Roadmap.module.css";

/**
 * How many cards a block shows before "+ N more", per layout: 5 with four blocks across, 6 with two across
 * (901–1240px), 3 on phones. A block folds only when it would hide at least two cards. The layouts switch in CSS,
 * so the server renders every card and nothing jumps when the page hydrates.
 */
const LIMITS = { wide: 5, two: 6, phone: 3 } as const;
type Layout = keyof typeof LIMITS;
const LAYOUTS = Object.keys(LIMITS) as Layout[];

/** One status as a big tonal block: count, name, what it means, its cards, and when it last changed. */
export function StatusBlock({
  status,
  items,
  updated,
  showVotes,
  changelog,
}: {
  status: StatusView;
  items: ItemView[];
  updated: ItemView["updated"] | null;
  showVotes: boolean;
  changelog: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const done = status.kind === "done";
  const sorted = [...items].sort((a, b) => (done ? (b.shipped?.iso ?? "").localeCompare(a.shipped?.iso ?? "") : b.votes - a.votes));
  // "Most wanted" / "Most loved" only means something once people voted: never on a card with 0 votes.
  const most = sorted.length > 1 ? sorted.reduce((best, i) => (i.votes > best.votes ? i : best)) : null;
  const top = most && most.votes > 0 ? most : null;
  const folds = Object.fromEntries(LAYOUTS.map((l) => [l, sorted.length > LIMITS[l] + 1])) as Record<Layout, boolean>;
  const anyFold = LAYOUTS.some((l) => folds[l]);
  const foldAttrs = Object.fromEntries(LAYOUTS.filter((l) => folds[l]).map((l) => [`data-fold-${l}`, ""]));
  const headId = `ph-${status.id}`;

  return (
    <section className={`${styles.panel} ${styles[status.kind]}`} data-tone={status.tone} data-morph="" aria-labelledby={headId}>
      <Deco shape={KIND_SHAPE[status.kind]} className={styles.panelDeco} />
      <header className={styles.head}>
        <div className={styles.count} aria-hidden="true">
          {sorted.length}
        </div>
        <h2 className={styles.name} id={headId}>
          <StatusGlyph kind={status.kind} size={20} className={styles.glyph} />
          <span>{status.label}</span>
          <span className="sr">
            , {sorted.length} item{sorted.length === 1 ? "" : "s"}
          </span>
        </h2>
        <p className={styles.say}>{status.description}</p>
      </header>

      {sorted.length ? (
        <ul className={styles.cards} {...foldAttrs} data-open={expanded ? "" : undefined}>
          {sorted.map((item, j) => (
            <ItemCard key={item.id} item={item} index={j} badge={top?.id === item.id ? (done ? "loved" : "wanted") : null} showVotes={showVotes} />
          ))}
        </ul>
      ) : (
        <p className={styles.pEmpty}>Nothing here right now</p>
      )}

      {(anyFold || done || updated) && (
        <div className={styles.foot}>
          {anyFold && (
            <button
              type="button"
              className={`${buttonClass("soft", "sm")} ${styles.more}`}
              {...foldAttrs}
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
            >
              {expanded
                ? "Show fewer"
                : LAYOUTS.filter((l) => folds[l]).map((l) => (
                    <span key={l} className={styles[`only-${l}`]}>
                      + {sorted.length - LIMITS[l]} {done ? "older" : "more"}
                    </span>
                  ))}
            </button>
          )}
          {done
            ? changelog && (
                <Link className={`${styles.toCl} sl`} href="/changelog" {...foldAttrs} aria-label="See all in the changelog">
                  {LAYOUTS.map((l) => (
                    <span key={l} className={styles[`only-${l}`]}>
                      {folds[l] ? "Changelog" : "See all in the changelog"}
                    </span>
                  ))}
                  <Icon name="arrow_forward" size={18} />
                </Link>
              )
            : updated && (
                <Updated date={updated} className={`${styles.fresh} ${status.kind === "progress" ? styles.live : ""}`} attrs={foldAttrs} />
              )}
        </div>
      )}
    </section>
  );
}

/** "Updated yesterday", with the day on hover, both in the reader's time zone. */
function Updated({ date, className, attrs }: { date: ItemView["updated"]; className: string; attrs: Record<string, string> }) {
  const d = useLocalDate(date);
  return (
    <span className={className} {...attrs} title={`Last change ${d.long}`}>
      <i aria-hidden="true" />
      Updated {d.ago}
    </span>
  );
}
