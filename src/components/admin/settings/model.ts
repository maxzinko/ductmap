/**
 * Settings (prototypes/34-admin-settings.html): the shapes the screen edits and the pure logic around them.
 * No React and no server code, so the screen, the server actions and the tests share it.
 *
 * Everything in `Work` waits for the Save bar: the screen keeps the saved copy and a working copy, and the bar counts
 * how they differ. Team actions, uploads, tests and deleting the board happen at once and aren't part of it.
 */
import type { DeclineTemplate, HeroArt } from "@/db/schema";
import type { StatusKind, Tone } from "@/lib/view";

export type SectionId = "general" | "roadmap" | "requests" | "changelog" | "domain" | "team" | "agents" | "integrations" | "ai" | "billing" | "smtp" | "data";

export type StatusDraft = { id: string; kind: StatusKind; label: string; description: string; color: Tone; hidden: boolean };
/** A saved area has its database id; a new one gets a temporary `new:` id until it's saved. */
export type AreaDraft = { id: string; name: string };

export type AiFlags = { on: boolean; dup: boolean; draft: boolean; summary: boolean };
export const AI_DEFAULTS: AiFlags = { on: true, dup: true, draft: true, summary: true };

export type SmtpDraft = { host: string; port: string; security: "starttls" | "tls" | "none"; user: string; password: string; from: string };

export type Work = {
  general: {
    name: string;
    tagline: string;
    website: string;
    logoUrl: string | null;
    color: string;
    badge: boolean;
    sections: { roadmap: boolean; requests: boolean; changelog: boolean };
  };
  statuses: StatusDraft[];
  display: { showBugs: boolean; showVotes: boolean; showFilterCounts: boolean };
  areas: { list: AreaDraft[]; show: boolean };
  requests: {
    whoCanPost: "verified" | "approve";
    suggestDuplicates: boolean;
    duplicateMethod: "keywords" | "gemini";
    declineTemplates: DeclineTemplate[];
    notifyTeam: boolean;
  };
  changelog: { digest: "instant" | "weekly"; emailFooter: "minimal" | "links"; defaultArt: HeroArt };
  /** `key`: a new Gemini key typed here ("" keeps the saved one). `removeKey`: forget the saved one. */
  ai: AiFlags & { key: string; removeKey: boolean };
  /** Null when SMTP comes from the environment (read-only) or on the cloud. `password` "" keeps the saved one. */
  smtp: SmtpDraft | null;
};

export type WorkKey = keyof Work;

/** Which section of the rail each part of the working copy belongs to. */
export const KEY_SECTION: Record<WorkKey, SectionId> = {
  general: "general",
  statuses: "roadmap",
  display: "roadmap",
  areas: "roadmap",
  requests: "requests",
  changelog: "changelog",
  ai: "ai",
  smtp: "smtp",
};

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

/** One per changed field, one per changed list entry (prototype 34's count). */
export function nDiff(a: unknown, b: unknown): number {
  if (same(a, b)) return 0;
  if ((isObj(a) || a == null) && (isObj(b) || b == null)) {
    const x = (a ?? {}) as Record<string, unknown>;
    const y = (b ?? {}) as Record<string, unknown>;
    return [...new Set([...Object.keys(x), ...Object.keys(y)])].reduce((n, k) => n + nDiff(x[k], y[k]), 0);
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    let n = 0;
    for (let i = 0; i < Math.max(a.length, b.length); i++) if (!same(a[i], b[i])) n++;
    return n;
  }
  return 1;
}

/** Areas: one per added, deleted or renamed area, one if "show" changed, one if the order of the kept ones changed. */
export function areaDiff(w: Work["areas"], s: Work["areas"]): number {
  const sm = new Map(s.list.map((a) => [a.id, a.name]));
  const wm = new Map(w.list.map((a) => [a.id, a.name]));
  let n = w.show !== s.show ? 1 : 0;
  for (const a of w.list) if (!sm.has(a.id) || sm.get(a.id) !== a.name) n++;
  for (const a of s.list) if (!wm.has(a.id)) n++;
  const wo = w.list.filter((a) => sm.has(a.id)).map((a) => a.id).join();
  const so = s.list.filter((a) => wm.has(a.id)).map((a) => a.id).join();
  return n + (wo !== so ? 1 : 0);
}

/** The parts of the working copy that differ from the saved one. */
export function dirtyKeys(work: Work, saved: Work): WorkKey[] {
  return (Object.keys(work) as WorkKey[]).filter((k) => !same(view(k, work), view(k, saved)));
}

// The Gemini key field counts as one change, whatever is typed.
function view(k: WorkKey, w: Work): unknown {
  if (k === "ai") return { ...w.ai, key: w.ai.key.trim() ? "set" : "" };
  if (k === "smtp" && w.smtp) return { ...w.smtp, password: w.smtp.password ? "set" : "" };
  return w[k];
}

/** How many settings the Save bar says are unsaved. */
export function changeCount(work: Work, saved: Work): number {
  const keys = dirtyKeys(work, saved);
  const n = keys.reduce((t, k) => t + (k === "areas" ? areaDiff(work.areas, saved.areas) : nDiff(view(k, work), view(k, saved))), 0);
  return keys.length ? Math.max(1, n) : 0;
}

/** Sections with unsaved changes, in rail order. */
export function dirtySections(work: Work, saved: Work, order: SectionId[]): SectionId[] {
  const set = new Set(dirtyKeys(work, saved).map((k) => KEY_SECTION[k]));
  return order.filter((id) => set.has(id));
}

/** Only the changed parts, for the save action. */
export function patchOf(work: Work, saved: Work): Partial<Work> {
  const out: Partial<Work> = {};
  for (const k of dirtyKeys(work, saved)) (out as Record<string, unknown>)[k] = work[k];
  return out;
}

/* ---------- areas ---------- */

export const normName = (v: string) => v.trim().replace(/\s+/g, " ");

/** The area with the same name (any case), other than `exceptId`. */
export function areaClash(list: AreaDraft[], name: string, exceptId?: string): AreaDraft | undefined {
  const n = normName(name).toLowerCase();
  return list.find((a) => a.id !== exceptId && a.name.toLowerCase() === n);
}

export function moveArea(list: AreaDraft[], id: string, by: number): AreaDraft[] {
  const k = list.findIndex((a) => a.id === id);
  const j = k + by;
  if (k < 0 || j < 0 || j >= list.length) return list;
  const next = list.slice();
  const [x] = next.splice(k, 1);
  next.splice(j, 0, x);
  return next;
}

/* ---------- words ---------- */

export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;

export function joinAnd(a: string[]) {
  return a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`;
}

/** "harbor.app" → "https://harbor.app"; blank stays blank. */
export function normalizeWebsite(v: string): string {
  const t = v.trim();
  if (!t) return "";
  return /^https?:\/\//i.test(t) ? t : `https://${t}`;
}

/** What the website field shows: the address without "https://" and a trailing slash. */
export const showWebsite = (v: string | null) => (v ?? "").replace(/^https?:\/\//i, "").replace(/\/$/, "");

/** Invites run out after a week. */
export const INVITE_DAYS = 7;

/** "in 6 days", "tomorrow", "today" (for the invite page and the team list). */
export function daysLeft(expiresAt: Date, now: Date): string {
  const d = Math.ceil((expiresAt.getTime() - now.getTime()) / 86_400_000);
  if (d <= 0) return "today";
  if (d === 1) return "tomorrow";
  return `in ${d} days`;
}

/** Sensible starting name for someone who joins from an invite: "jordan.lee@x" → "Jordan Lee". */
export function nameFromEmail(email: string): string {
  const local = email.split("@")[0] ?? "";
  const words = local
    .split(/[._+-]+/)
    .filter((w) => /[a-z]/i.test(w))
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
  return words.join(" ").slice(0, 80) || "Teammate";
}
