"use client";

import { useEffect, useRef, useState } from "react";
import type { VoteTarget } from "@/lib/visitor-actions";
import type { Tone } from "@/lib/view";
import { voteText } from "../visitor/model";
import { useVisitor, useVoteState } from "../visitor/VisitorProvider";
import { Icon } from "./Icon";
import styles from "./Vote.module.css";

/**
 * The upvote button. Sizes: sm (cards), cell (request rows), lg (the dialogs' main action).
 *
 * Pressed and the count come from this browser's visitor state (VisitorProvider), so the cached page stays the same
 * for everyone. A tap votes at once (or asks for an email first); tapping again takes the vote back. While a code is
 * on its way the button says "Confirm". `locked` explains why it can't be pressed (a request waiting for approval).
 */
export function Vote({
  target,
  title,
  votes,
  showVotes,
  size,
  tone,
  className,
  locked,
}: {
  target: VoteTarget;
  title: string;
  votes: number;
  showVotes: boolean;
  size: "sm" | "cell" | "lg";
  tone?: Tone;
  className?: string;
  locked?: string;
}) {
  const v = useVisitor();
  const { voted, pending, count, pop } = useVoteState(target, votes);
  const ref = useRef<HTMLButtonElement>(null);
  // The number rolls up or down when it changes (not when the page first shows it).
  const [prev, setPrev] = useState(count);
  const [dir, setDir] = useState<"up" | "down" | null>(null);
  if (count !== prev) {
    setPrev(count);
    setDir(count > prev ? "up" : "down");
  }

  // Counted pops, taken back squishes (WAAPI, so a class change on the button can't cut it short).
  const n = pop?.n ?? 0;
  useEffect(() => {
    const el = ref.current;
    if (!n || !el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const up = pop?.up !== false;
    el.animate([{ transform: `scale(${up ? 0.84 : 0.92})` }, { transform: "none" }], {
      duration: up ? 560 : 400,
      easing: getComputedStyle(el).getPropertyValue(up ? "--spring-bouncy" : "--spring-fast").trim() || "ease-out",
    });
    el.querySelector("svg")?.animate([{ transform: "translateY(5px)" }, { transform: "none" }], { duration: 500, easing: "ease-out" });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one animation per bump
  }, [n]);

  const label = pending
    ? `Confirm your vote for ${title}`
    : `${voted ? "Remove your vote from" : "Upvote"} ${title}${showVotes ? ` (${count} ${count === 1 ? "vote" : "votes"})` : ""}`;
  return (
    <button
      ref={ref}
      type="button"
      className={[styles.vote, styles[size], !showVotes && size === "sm" && !pending && styles.hidden, pending && styles.pending, "sl", className].filter(Boolean).join(" ")}
      data-tone={tone}
      data-vote=""
      aria-pressed={voted}
      aria-label={label}
      aria-disabled={locked ? true : undefined}
      title={locked}
      onClick={(e) => {
        if (locked) return;
        v.vote(target, votes, { title, tone }, e.currentTarget);
      }}
    >
      <Icon name={pending ? "hourglass_empty" : "shift"} fill={pending ? false : "auto"} />
      {size === "lg" && <span>{pending ? "Confirm vote" : voted ? "Upvoted" : "Upvote"}</span>}
      {pending ? (
        size !== "lg" && <span className={styles.w}>Confirm</span>
      ) : showVotes ? (
        <span className={`${styles.n} num`}>
          <span key={count} className={dir ? styles[dir] : undefined}>
            {count}
          </span>
        </span>
      ) : (
        size === "cell" && <span className={styles.w}>Vote</span>
      )}
    </button>
  );
}

/** "36 people want this" beside a dialog's vote, "You and 35 others" once you voted. */
export function VoteText({ target, votes, showVotes, className }: { target: VoteTarget; votes: number; showVotes: boolean; className?: string }) {
  const { voted, count } = useVoteState(target, votes);
  return <span className={className}>{voteText(count, showVotes, voted)}</span>;
}
