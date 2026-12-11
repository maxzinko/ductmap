/**
 * The small pure parts of the visitor side of the public page: vote counts shown while the cached page catches up,
 * the notes the emailed link lands with, and checking an email address. Safe to import anywhere; tested in
 * model.test.ts.
 */

export type VoteKey = `${"item" | "request"}:${string}`;

export const voteKey = (t: { kind: "item" | "request"; id: string }): VoteKey => `${t.kind}:${t.id}`;

/**
 * A vote changed in this browser. The public page is cached and shared, so its counts catch up later (the server
 * refreshes them in the background). Until then the button shows `count`; `base` is the page's count it was worked
 * out from. Once the page shows a different count, that one is fresh and wins.
 */
export type VoteOverride = { base: number; count: number };

export function shownCount(votes: number, o: VoteOverride | undefined) {
  return o && o.base === votes ? o.count : votes;
}

/** The override after voting (`on`) or taking a vote back, from what the button shows now. */
export function toggledCount(votes: number, o: VoteOverride | undefined, on: boolean): VoteOverride {
  return { base: votes, count: Math.max(0, shownCount(votes, o) + (on ? 1 : -1)) };
}

/** "36 people want this" beside a dialog's vote, saying so when one of them is you. */
export function voteText(votes: number, showVotes: boolean, voted = false) {
  if (!showVotes) return voted ? "You want this too" : "Want it? Give it a vote";
  if (voted) return votes <= 1 ? "Just you so far" : `You and ${votes - 1} other${votes - 1 === 1 ? "" : "s"}`;
  return votes === 1 ? "1 person wants this" : `${votes} people want this`;
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** What's wrong with an email as typed, or "" when it looks right. */
export function emailProblem(raw: string) {
  const v = raw.trim();
  if (!v) return "Type your email first.";
  return EMAIL_RE.test(v) ? "" : "That doesn’t look like an email yet. Check for a typo?";
}

/* ---------- where the emailed link lands (src/app/v/confirm/route.ts) ---------- */

export type LandingNote =
  | { kind: "confirmed"; what: "vote"; target: { kind: "item" | "request"; id: string } | null }
  | { kind: "confirmed"; what: "post"; request: string | null }
  | { kind: "confirmed"; what: "subscribe"; weekly: boolean }
  | { kind: "confirmed"; what: "signin" }
  | { kind: "expired"; for: "vote"; target: { kind: "item" | "request"; id: string } }
  | { kind: "expired"; for: "post" | "subscribe" | null };

const PARAMS = ["confirmed", "item", "request", "digest", "link", "for"];

const uuidish = (s: string | null) => (s && /^[0-9a-f-]{36}$/i.test(s) ? s : null);

/** Reads `?confirmed=…&item=|request=` or `?link=expired…` from a landing URL's search. */
export function landingNote(search: string): LandingNote | null {
  const q = new URLSearchParams(search);
  const item = uuidish(q.get("item"));
  const request = uuidish(q.get("request"));
  const target = item ? { kind: "item" as const, id: item } : request ? { kind: "request" as const, id: request } : null;
  if (q.get("link") === "expired") {
    if (target) return { kind: "expired", for: "vote", target };
    const f = q.get("for");
    return { kind: "expired", for: f === "post" || f === "subscribe" ? f : null };
  }
  switch (q.get("confirmed")) {
    case "vote":
      return { kind: "confirmed", what: "vote", target };
    case "post":
      return { kind: "confirmed", what: "post", request };
    case "subscribe":
      return { kind: "confirmed", what: "subscribe", weekly: q.get("digest") === "weekly" };
    case "signin":
      return { kind: "confirmed", what: "signin" };
    default:
      return null;
  }
}

/** The same URL without the landing parameters, for history.replaceState. */
export function withoutLanding(href: string) {
  const u = new URL(href);
  for (const p of PARAMS) u.searchParams.delete(p);
  return `${u.pathname}${u.search}${u.hash}`;
}
