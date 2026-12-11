/**
 * The admin roadmap's data shapes and pure logic (prototype 32): targets and their labels, the timeline's columns,
 * who hears about a move, ordering inside a status, and the light Markdown the item editor reads and writes.
 * No React and no server code, so the page, the actions and the tests all share it.
 */
import type { MailBoard } from "@/lib/emails/visitor";
import { blocks, inlineHtml, mdToHtml } from "@/lib/markdown";
import type { StatusKind, Tone } from "@/lib/view";

export type TargetKind = "none" | "soon" | "month" | "quarter";
export type Target = { kind: TargetKind; value: string | null };

export type AdminStatus = { id: string; kind: StatusKind; label: string; tone: Tone; hidden: boolean };
export type AdminArea = { id: string; name: string };

export type LinkedRequest = { id: string; title: string; status: string; author: string | null; votes: number };
/** One history line. `agent`: made by an AI agent with an API key, and `actor` is the key's name. */
export type ActivityLine = { id: string; kind: string; data: Record<string, unknown>; at: string; actor: string | null; actorImage: string | null; agent?: boolean };
export type ItemPost = { id: string; title: string; version: string | null; status: "draft" | "scheduled" | "published"; date: string | null };

export type AdminItem = {
  id: string;
  type: "feature" | "bug";
  statusId: string;
  areaId: string | null;
  title: string;
  /** Markdown. */
  description: string;
  targetKind: TargetKind;
  targetValue: string | null;
  visibility: "public" | "team";
  position: number;
  shippedOn: string | null;
  archived: boolean;
  /** ISO timestamp of the last change. */
  updatedAt: string;
  /** Distinct confirmed voters on the item and on the requests linked to it: the people a status email reaches. */
  votes: number;
  /** Confirmed votes on the item itself. */
  direct: number;
  /** The first few voters' names (earliest first), for the avatar stack and the email preview. */
  voters: { name: string; since: string }[];
  links: LinkedRequest[];
  posts: ItemPost[];
  activity: ActivityLine[];
};

export type RoadmapData = {
  board: { name: string; host: string; tones: Tone[]; logoUrl: string | null; /** For the real email previews. */ mail: MailBoard };
  me: { name: string };
  /** Today as an ISO day, from the server, so the server and the browser agree. */
  today: string;
  statuses: AdminStatus[];
  areas: AdminArea[];
  items: AdminItem[];
};

/* ---------- moves that close the loop ---------- */

/** Who hears about a move: shipping always; planning when it comes out of the backlog. */
export function mailKind(from: StatusKind, to: StatusKind): "shipped" | "planned" | null {
  if (to === "done" && from !== "done") return "shipped";
  if (to === "planned" && from === "backlog") return "planned";
  return null;
}

/* ---------- targets ---------- */

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "2026-11" ↔ a month index (year × 12 + month), so months compare and add as numbers. */
const mIndex = (v: string) => {
  const [y, m] = v.split("-").map(Number);
  return y * 12 + (m - 1);
};
const mValue = (i: number) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
const qOf = (i: number) => `${Math.floor(i / 12)}-Q${Math.floor((i % 12) / 3) + 1}`;
/** The first month index of a quarter value "2027-Q1". */
const qStart = (v: string) => {
  const [y, q] = v.split("-Q").map(Number);
  return y * 12 + (q - 1) * 3;
};

export const isMonth = (v: string | null) => !!v && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
export const isQuarter = (v: string | null) => !!v && /^\d{4}-Q[1-4]$/.test(v);

/** "Dec 2026", "Q1 2027", "Soon", or "" for none. `long` spells the month out. */
export function targetLabel(t: Target, long = false): string {
  if (t.kind === "soon") return "Soon";
  if (t.kind === "month" && isMonth(t.value)) {
    const i = mIndex(t.value!);
    return `${(long ? MONL : MON)[i % 12]} ${Math.floor(i / 12)}`;
  }
  if (t.kind === "quarter" && isQuarter(t.value)) {
    const [y, q] = t.value!.split("-");
    return `${q} ${y}`;
  }
  return "";
}

export function targetLong(t: Target): string {
  return t.kind === "none" ? "No target" : t.kind === "soon" ? "Soon, no date promised" : targetLabel(t, true);
}

export const sameTarget = (a: Target, b: Target) => a.kind === b.kind && (a.kind === "month" || a.kind === "quarter" ? a.value === b.value : true);

/** The months and quarters the editor offers: eight months and four quarters from today, plus the current value. */
export function targetChoices(today: string, current: Target) {
  const now = mIndex(today.slice(0, 7));
  const months = Array.from({ length: 8 }, (_, k) => mValue(now + k));
  const quarters = Array.from({ length: 4 }, (_, k) => qOf(now + k * 3));
  if (current.kind === "month" && isMonth(current.value) && !months.includes(current.value!)) months.unshift(current.value!);
  if (current.kind === "quarter" && isQuarter(current.value) && !quarters.includes(current.value!)) quarters.unshift(current.value!);
  return { months, quarters };
}

/* ---------- timeline columns ---------- */

export type TimelineColumn = { key: string; label: string; sub: string; now?: boolean };

/**
 * Soon, this month, next month, the quarter of the month after, the quarter after that, and Later.
 * In November 2026: Soon · November · December · Q1 2027 · Q2 2027 · Later (July 2027 on).
 */
export function timelineColumns(today: string): TimelineColumn[] {
  const now = mIndex(today.slice(0, 7));
  const q1 = qOf(now + 2);
  const q2 = qOf(qStart(q1) + 3);
  const later = qStart(q2) + 3;
  const qCol = (q: string): TimelineColumn => {
    const s = qStart(q);
    return { key: `q:${q}`, label: targetLabel({ kind: "quarter", value: q }), sub: `${MON[s % 12]} – ${MON[(s + 2) % 12]}` };
  };
  return [
    { key: "soon", label: "Soon", sub: "No date yet" },
    { key: `m:${mValue(now)}`, label: MONL[now % 12], sub: "This month", now: true },
    { key: `m:${mValue(now + 1)}`, label: MONL[(now + 1) % 12], sub: String(Math.floor((now + 1) / 12)) },
    qCol(q1),
    qCol(q2),
    { key: "later", label: "Later", sub: `${MONL[later % 12]} ${Math.floor(later / 12)} on` },
  ];
}

/** Which timeline column a target falls in, or null when it has none. Overdue targets show under this month. */
export function timelineColumn(t: Target, today: string): string | null {
  if (t.kind === "none") return null;
  if (t.kind === "soon") return "soon";
  const now = mIndex(today.slice(0, 7));
  const cols = timelineColumns(today);
  const q1 = qStart(cols[3].key.slice(2));
  const q2 = qStart(cols[4].key.slice(2));
  if (t.kind === "month" && isMonth(t.value)) {
    const i = mIndex(t.value!);
    if (i <= now) return `m:${mValue(now)}`;
    if (i === now + 1) return `m:${mValue(now + 1)}`;
    if (i < q1 + 3) return cols[3].key;
    if (i < q2 + 3) return cols[4].key;
    return "later";
  }
  if (t.kind === "quarter" && isQuarter(t.value)) {
    const s = qStart(t.value!);
    if (s + 2 < now) return `m:${mValue(now)}`;
    if (s === q1) return cols[3].key;
    if (s === q2) return cols[4].key;
    if (s < q1) return `m:${mValue(now + 1)}`;
    return "later";
  }
  return null;
}

/** The target an item gets when it's dropped in a column. Keeps its own target if that already falls there. */
export function targetForColumn(col: string, current: Target, today: string): Target {
  if (timelineColumn(current, today) === col) return current;
  if (col === "soon") return { kind: "soon", value: null };
  if (col.startsWith("m:")) return { kind: "month", value: col.slice(2) };
  if (col.startsWith("q:")) return { kind: "quarter", value: col.slice(2) };
  const cols = timelineColumns(today);
  return { kind: "quarter", value: qOf(qStart(cols[4].key.slice(2)) + 3) };
}

/* ---------- order inside a status ---------- */

/** Moves `id` to `index` in `ids` (adding it if it came from elsewhere). The index is clamped. */
export function placeAt(ids: string[], id: string, index: number): string[] {
  const rest = ids.filter((x) => x !== id);
  const at = Math.max(0, Math.min(index, rest.length));
  return [...rest.slice(0, at), id, ...rest.slice(at)];
}

/* ---------- light Markdown: shared with the public page, see src/lib/markdown.ts ---------- */

export { inlineHtml, mdToHtml };

/** The description as one line of plain text (search, the email preview). */
export function mdToPlain(md: string): string {
  return blocks(md)
    .map((b) => (b.kind === "p" ? b.lines.join(" ") : b.items.join(". ")))
    .join(" ")
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(/(^|\W)[*_](.+?)[*_](?=\W|$)/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim();
}

/** The bits of a DOM node htmlToMd reads, so it runs (and is tested) without a browser. */
export type MdNode = { nodeType: number; nodeName: string; textContent: string | null; childNodes: ArrayLike<MdNode> };

/** The editor's contenteditable back to Markdown. Anything but the few supported tags keeps only its text. */
export function htmlToMd(root: MdNode): string {
  const inline = (n: MdNode): string => {
    if (n.nodeType === 3) return (n.textContent ?? "").replace(/ /g, " ");
    if (n.nodeType !== 1) return "";
    const tag = n.nodeName.toUpperCase();
    if (tag === "BR") return "\n";
    const inner = Array.from(n.childNodes).map(inline).join("");
    if (!inner.trim()) return inner;
    const lead = inner.match(/^\s*/)![0];
    const trail = inner.match(/\s*$/)![0];
    const core = inner.trim();
    if (tag === "STRONG" || tag === "B") return `${lead}**${core}**${trail}`;
    if (tag === "EM" || tag === "I") return `${lead}_${core}_${trail}`;
    return inner;
  };
  const out: string[] = [];
  let para = "";
  const flush = () => {
    const lines = para
      .split("\n")
      .map((l) => l.replace(/[ \t]+/g, " ").trim())
      .filter(Boolean);
    if (lines.length) out.push(lines.join("\n"));
    para = "";
  };
  const block = (n: MdNode) => {
    const tag = n.nodeType === 1 ? n.nodeName.toUpperCase() : "";
    if (tag === "UL" || tag === "OL") {
      flush();
      const items = Array.from(n.childNodes)
        .filter((c) => c.nodeType === 1 && c.nodeName.toUpperCase() === "LI")
        .map((li) => inline(li).replace(/\s+/g, " ").trim())
        .filter(Boolean);
      if (items.length) out.push(items.map((t, k) => (tag === "OL" ? `${k + 1}. ${t}` : `- ${t}`)).join("\n"));
    } else if (tag === "P" || tag === "DIV") {
      flush();
      Array.from(n.childNodes).forEach(block);
      flush();
    } else {
      para += inline(n);
    }
  };
  Array.from(root.childNodes).forEach(block);
  flush();
  return out.join("\n\n");
}
