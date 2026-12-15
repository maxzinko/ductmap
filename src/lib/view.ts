/**
 * View models for the public board page: plain, serialisable shapes with every date already formatted, so client
 * components render the same text as the server. Types and display constants only; safe to import anywhere.
 * The server builds them in board-view.ts.
 */
import type { Target } from "./format";
import type { Note, ProseBlock } from "./post-body";

export type Tone = "gray" | "violet" | "blue" | "cyan" | "green" | "amber" | "orange" | "pink";
export type StatusKind = "backlog" | "planned" | "progress" | "done";

export type Section = "roadmap" | "requests" | "changelog";

export type StatusView = { id: string; kind: StatusKind; label: string; description: string; tone: Tone };

/** A date as the page writes it. `at` is the moment, for dates that are one (see useLocalDate); a plain day has none. */
export type DateView = { iso: string; short: string; long: string; ago: string; at?: string };

export type ItemView = {
  id: string;
  type: "feature" | "bug";
  statusId: string;
  title: string;
  description: string;
  area: string | null;
  votes: number;
  target: Target | null;
  shipped: DateView | null;
  updated: DateView;
};

export type RequestStatus = "open" | "review" | "accepted" | "declined";

export type RequestView = {
  id: string;
  title: string;
  description: string;
  status: RequestStatus;
  author: string;
  /** The roadmap item it became, when that item is public. */
  itemId: string | null;
  votes: number;
  created: DateView;
  /** The team's public reply, and who wrote it. */
  reply: { text: string; by: string } | null;
  /** Why it was declined, when it was and the team said. */
  declineReason: string | null;
};

export type PostView = {
  id: string;
  version: string | null;
  title: string;
  tags: ("new" | "improved" | "fixed")[];
  date: DateView;
  /** The story: paragraphs and lists of inline Markdown (post-body.ts). */
  prose: ProseBlock[];
  notes: Note[];
  /** Linked roadmap items. `statusId` is null when the item's status is hidden from the roadmap. */
  items: { id: string; title: string; statusId: string | null }[];
  tone: Tone;
  art: PostArtView;
};

/** A release's hero art: generated shapes (seeds 0–5 are prototype 29's six compositions), an image, or none. */
export type PostArtView = { kind: "shapes"; seed: number } | { kind: "image"; url: string } | { kind: "none" };

export type BoardSettingsView = {
  showBugs: boolean;
  showVotes: boolean;
  showFilterCounts: boolean;
  sections: Record<Section, boolean>;
  /** "Similar ideas" under the title while someone writes a request (Settings → Requests). */
  suggestDuplicates: boolean;
};

/** Default copy under each block name, by kind (used when the owner left the description empty). */
export const KIND_SAY: Record<StatusKind, string> = {
  backlog: "Good ideas, not scheduled yet.",
  planned: "On the list. Starting soon.",
  progress: "Being built right now.",
  done: "Shipped. Go try it!",
};

export const REQUEST_STATUS: Record<RequestStatus, { label: string; tone: Tone; note: string }> = {
  open: { label: "Open", tone: "blue", note: "Collecting votes. More votes, sooner look." },
  review: { label: "Under review", tone: "amber", note: "We’re sizing it up right now." },
  accepted: { label: "Accepted", tone: "green", note: "It’s on the roadmap. Follow along!" },
  declined: { label: "Not for now", tone: "gray", note: "Not a fit today. We say why." },
};

export const NOTE_TAG: Record<"new" | "improved" | "fixed", { label: string; tone: Tone }> = {
  new: { label: "New", tone: "green" },
  improved: { label: "Improved", tone: "blue" },
  fixed: { label: "Fixed", tone: "orange" },
};

/** Releases take turns through these colours, newest first. */
export const RELEASE_TONES: Tone[] = ["violet", "green", "blue", "orange", "pink", "cyan"];

export type BoardView = {
  statuses: StatusView[];
  items: ItemView[];
  requests: RequestView[];
  posts: PostView[];
};

/** What the item and request dialogs need, keyed by id. Built on the server and handed to the dialog provider. */
export type ItemDetail = ItemView & {
  entry: { id: string; label: string; title: string; tone: Tone } | null;
  request: { id: string; author: string; title: string; tone: Tone } | null;
};

export type DetailData = {
  statuses: StatusView[];
  items: Record<string, ItemDetail>;
  requests: Record<string, RequestView>;
  showVotes: boolean;
  sections: Record<Section, boolean>;
};
