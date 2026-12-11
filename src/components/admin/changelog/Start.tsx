"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import type { ShippedItem } from "@/lib/changelog-draft";
import { Button, buttonClass } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import { Deco } from "../../ui/Shapes";
import { ShapeBadge, plural } from "./bits";
import { Picker } from "./Picker";
import s from "./Changelog.module.css";

/**
 * "What shipped?" (prototype 33): a new post starts from a checklist of shipped items, the ones since the last post
 * already picked. "Write the draft" builds a first draft from them (no AI); "Start blank" skips it.
 */
export function Start({
  items,
  since,
  picked,
  lastDate,
  onToggle,
  onWrite,
  onBlank,
}: {
  items: ShippedItem[];
  since: string[];
  picked: string[];
  lastDate: string | null;
  onToggle: (id: string) => void;
  onWrite: () => void;
  onBlank: () => void;
}) {
  const h1 = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const first = document.querySelector<HTMLElement>("[data-pick]");
    (first ?? h1.current)?.focus({ preventScroll: true });
  }, []);
  const n = picked.length;
  const voters = picked.reduce((a, id) => a + (items.find((i) => i.id === id)?.votes ?? 0), 0);
  return (
    <div className={`${s.startPage}`}>
      <section className={`${s.start} ${s.morphy}`} data-tone="green" aria-labelledby="st-h">
        <Deco shape={["softburst", "sunny"]} className={`${s.deco} ${s.stDeco}`} />
        <Link className={buttonClass("text", "md", s.stBack)} href="/admin/changelog">
          <Icon name="arrow_back" />
          Changelog
        </Link>
        <br />
        <ShapeBadge icon="rocket_launch" />
        <h1 id="st-h" ref={h1} tabIndex={-1}>
          What shipped?
        </h1>
        <p>Pick what this post is about. Each item becomes a line under its tag, and you get a first draft to make your own.</p>
        <div className={s.pickBox}>
          <Picker items={items} since={since} picked={picked} lastDate={lastDate} selfId={null} onToggle={onToggle} />
        </div>
        <div className={s.stFoot}>
          <Button variant="text" className={s.inkBtn} onClick={onBlank}>
            Start blank
          </Button>
          <span className={s.grow} />
          <span className={s.q} aria-live="polite">
            {n ? `${plural(n, "item")}, ${plural(voters, "voter")} to tell` : "Nothing picked"}
          </span>
          <Button variant="strong" size="lg" onClick={onWrite}>
            <Icon name="edit" />
            {n ? "Write the draft" : "Start writing"}
          </Button>
        </div>
      </section>
    </div>
  );
}
