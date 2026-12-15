/**
 * What the Requests triage screen (prototypes/30-admin-triage.html) gets from the server: plain, serialisable shapes
 * with dates already formatted. Built in src/lib/server/admin-requests.ts. Types and display constants only.
 */
import type { DeclineTemplate } from "@/db/schema";
import type { ShapeName } from "@/lib/shapes";
import type { StatusView, Tone } from "@/lib/view";

export type TriageStatus = "pending" | "new" | "review" | "accepted" | "declined" | "merged";
export type ItemType = "feature" | "bug";

export type TriageRequest = {
  id: string;
  title: string;
  description: string;
  type: ItemType;
  status: TriageStatus;
  author: string;
  /** `iso` and `at` are the moment it was posted; `ago` is rewritten in the reader's time zone (LocalDate). */
  created: { iso: string; ago: string; short: string; long: string; at: string };
  /** Confirmed votes. */
  votes: number;
  /** The first few voters' names, for the avatar stack. */
  voters: string[];
  itemId: string | null;
  mergedIntoId: string | null;
  declineReason: string | null;
  reply: { text: string; by: string } | null;
  /** The earlier request or roadmap item this one seems to repeat (keyword similarity), while it's still open. */
  dup: { kind: "request" | "item"; id: string } | null;
};

export type TriageItem = {
  id: string;
  title: string;
  description: string;
  type: ItemType;
  statusId: string;
  votes: number;
  /** Shipped: it can't take new requests. */
  done: boolean;
};

export type TriageData = {
  requests: TriageRequest[];
  items: TriageItem[];
  /** Every roadmap status, hidden ones included. */
  statuses: StatusView[];
  templates: DeclineTemplate[];
  suggestDuplicates: boolean;
  publicUrl: string;
  /** Who is triaging, for the reply bubble. */
  me: string;
};

export const STATUS_META: Record<TriageStatus, { label: string; tone: Tone; shape: [ShapeName, ShapeName] }> = {
  pending: { label: "Waiting for approval", tone: "orange", shape: ["cookie7", "cookie9"] },
  new: { label: "New", tone: "blue", shape: ["flower", "clover8"] },
  review: { label: "Under review", tone: "amber", shape: ["sunny", "verysunny"] },
  accepted: { label: "Accepted", tone: "green", shape: ["cookie12", "burst12"] },
  declined: { label: "Declined", tone: "gray", shape: ["cookie4", "clover4"] },
  merged: { label: "Merged", tone: "violet", shape: ["clover4", "cookie4"] },
};
