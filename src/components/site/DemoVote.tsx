"use client";

import { useState } from "react";
import type { Tone } from "@/lib/view";
import { Icon } from "@/components/ui/Icon";
import styles from "@/components/ui/Vote.module.css";

/**
 * The board's upvote button (components/ui/Vote.tsx) for the site's example renders: same look and motion, but the
 * vote only lives in this tab. Nothing is sent anywhere.
 */
export function DemoVote({ title, votes, size = "sm", tone }: { title: string; votes: number; size?: "sm" | "cell"; tone?: Tone }) {
  const [on, setOn] = useState(false);
  const [dir, setDir] = useState<"up" | "down" | null>(null);
  const count = votes + (on ? 1 : 0);
  return (
    <button
      type="button"
      className={[styles.vote, styles[size], "sl"].join(" ")}
      data-tone={tone}
      aria-pressed={on}
      aria-label={`${on ? "Remove your vote from" : "Upvote"} ${title} (${count} votes, example)`}
      onClick={(e) => {
        setDir(on ? "down" : "up");
        setOn(!on);
        if (!on && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
          e.currentTarget.animate([{ transform: "scale(0.84)" }, { transform: "none" }], { duration: 560, easing: "cubic-bezier(.3,1.6,.5,1)" });
        }
      }}
    >
      <Icon name="shift" fill="auto" />
      <span className={`${styles.n} num`}>
        <span key={count} className={dir ? styles[dir] : undefined}>
          {count}
        </span>
      </span>
    </button>
  );
}
