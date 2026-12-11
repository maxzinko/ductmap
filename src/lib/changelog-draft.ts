/**
 * The changelog composer's model (prototype 33), as plain functions shared by the browser and the server:
 * the post's Markdown body to and from what the editor shows (prose, then tagged lines), the first draft built from
 * shipped items without AI, the next version number, and hero art.
 */
import { escapeInline, parseInline, parsePostBody, safeHref, type Inline, type NoteTag, type ProseBlock } from "./post-body";
import type { Tone } from "./view";

export type DraftLine = { id: string; tag: NoteTag; text: string; itemId: string | null };

/** A shipped roadmap item the post can link. */
export type ShippedItem = {
  id: string;
  title: string;
  type: "feature" | "bug";
  description: string;
  shippedOn: string | null;
  votes: number;
  /** Its roadmap status, for the chip in the preview. */
  statusId: string;
  tone: Tone;
  /** Another published or scheduled post that already links it. */
  inPost: { id: string; title: string } | null;
};

export const TAG_ORDER: NoteTag[] = ["new", "improved", "fixed"];

/** Bugs ship as fixes, everything else as new. */
export const itemTag = (i: Pick<ShippedItem, "type">): NoteTag => (i.type === "bug" ? "fixed" : "new");

export function sortTags(tags: NoteTag[]): NoteTag[] {
  return TAG_ORDER.filter((t) => tags.includes(t));
}

/* ---------- body ---------- */

/** The Markdown stored in posts.body: the prose, a blank line, then one "- New: …" per line. */
export function serializeBody(prose: ProseBlock[], lines: Pick<DraftLine, "tag" | "text">[]): string {
  const parts = prose
    .map((b) => (b.kind === "p" ? b.text.trim() : b.items.map((t) => `- ${t.trim()}`).join("\n")))
    .filter((s) => s && s !== "-");
  const notes = lines.filter((l) => l.text.trim()).map((l) => `- ${LABEL[l.tag]}: ${oneLine(l.text)}`);
  if (notes.length) parts.push(notes.join("\n"));
  return parts.join("\n\n");
}

const LABEL: Record<NoteTag, string> = { new: "New", improved: "Improved", fixed: "Fixed" };
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

let lineSeq = 0;
export const lineId = () => `l${Date.now().toString(36)}${(++lineSeq).toString(36)}`;

/**
 * Splits a stored body into what the editor shows. Lines are matched back to linked items by their title (the
 * Markdown doesn't record which item a line came from); untagged notes from older posts become "New".
 */
export function splitBody(body: string, linked: { id: string; title: string }[]): { prose: ProseBlock[]; lines: DraftLine[] } {
  const { prose, notes } = parsePostBody(body);
  const free = new Map(linked.map((i) => [i.title.trim().toLowerCase(), i.id]));
  const lines = notes.map((n) => {
    const key = n.text.trim().toLowerCase();
    const itemId = free.get(key) ?? null;
    if (itemId) free.delete(key);
    return { id: lineId(), tag: n.tag ?? "new", text: n.text, itemId };
  });
  return { prose, lines };
}

/* ---------- rich text: prose blocks ↔ the editor's HTML ---------- */

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function inlineHtml(nodes: Inline[]): string {
  return nodes
    .map((n) => {
      if (n.t === "text") return esc(n.v);
      if (n.t === "a") return `<a href="${esc(n.href)}">${inlineHtml(n.c)}</a>`;
      return `<${n.t}>${inlineHtml(n.c)}</${n.t}>`;
    })
    .join("");
}

/** The editor's starting HTML for some prose. */
export function proseHtml(prose: ProseBlock[]): string {
  return prose
    .map((b) => (b.kind === "p" ? `<p>${inlineHtml(parseInline(b.text))}</p>` : `<ul>${b.items.map((t) => `<li>${inlineHtml(parseInline(t))}</li>`).join("")}</ul>`))
    .join("");
}

/** A node of the editor's DOM, reduced to what matters (so this stays testable without a browser). */
export type RichNode = { text: string } | { tag: string; href?: string | null; children: RichNode[] };

const isText = (n: RichNode): n is { text: string } => "text" in n;

/** Inline Markdown for a run of rich nodes: bold, italic and links survive, anything else becomes its text. */
export function richInline(nodes: RichNode[]): string {
  return nodes
    .map((n) => {
      if (isText(n)) return escapeInline(n.text.replace(/\s+/g, " "));
      const inner = richInline(n.children);
      if (!inner.trim()) return inner;
      const t = n.tag.toLowerCase();
      if (t === "b" || t === "strong") return wrap(inner, "**");
      if (t === "i" || t === "em") return wrap(inner, "*");
      const href = t === "a" && n.href ? safeHref(n.href) : null;
      if (href) return `[${inner}](${href.replace(/[()\s]/g, (c) => encodeURIComponent(c))})`;
      if (t === "br") return " ";
      return inner;
    })
    .join("");
}

/** Keeps the spaces outside the marks, as Markdown wants: "** bold **" doesn't parse. */
function wrap(inner: string, mark: string) {
  const m = /^(\s*)(.*?)(\s*)$/s.exec(inner)!;
  return `${m[1]}${mark}${m[2]}${mark}${m[3]}`;
}

const BLOCK = new Set(["p", "div", "ul", "ol", "li", "h1", "h2", "h3", "h4", "blockquote"]);

/** The editor's DOM as prose blocks: paragraphs (p, div, loose text) and bulleted lists (ul, ol). */
export function richBlocks(nodes: RichNode[]): ProseBlock[] {
  const out: ProseBlock[] = [];
  let run: RichNode[] = [];
  const flush = () => {
    const text = richInline(run).trim();
    if (text) out.push({ kind: "p", text });
    run = [];
  };
  for (const n of nodes) {
    if (isText(n) || !BLOCK.has(n.tag.toLowerCase())) {
      if (!isText(n) && n.tag.toLowerCase() === "br") flush();
      else run.push(n);
      continue;
    }
    flush();
    const t = n.tag.toLowerCase();
    if (t === "ul" || t === "ol") {
      const items = n.children
        .filter((c) => !isText(c) && c.tag.toLowerCase() === "li")
        .map((li) => richInline((li as { children: RichNode[] }).children).trim())
        .filter(Boolean);
      if (items.length) out.push({ kind: "ul", items });
    } else {
      const inner = n.children;
      if (inner.some((c) => !isText(c) && BLOCK.has(c.tag.toLowerCase()))) out.push(...richBlocks(inner));
      else {
        const text = richInline(inner).trim();
        if (text) out.push({ kind: "p", text });
      }
    }
  }
  flush();
  return out;
}

/* ---------- first draft, no AI (prototype 33's "Write the draft") ---------- */

/** Lower-cases a leading capital, but not an acronym ("PDF"). */
const lc = (s: string) => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);

/** The lead item: features before bugs, then the most votes. */
export function leadItem<T extends Pick<ShippedItem, "type" | "votes">>(items: T[]): T | undefined {
  return [...items].sort((a, b) => Number(b.type === "feature") - Number(a.type === "feature") || b.votes - a.votes)[0];
}

/** "Since your last post" order: by tag (New, Improved, Fixed), then votes. */
export function sinceOrder<T extends Pick<ShippedItem, "type" | "votes">>(items: T[]): T[] {
  return [...items].sort((a, b) => TAG_ORDER.indexOf(itemTag(a)) - TAG_ORDER.indexOf(itemTag(b)) || b.votes - a.votes);
}

export function templateDraft(items: ShippedItem[], versions: (string | null)[]) {
  const lines: DraftLine[] = items.map((i) => ({ id: lineId(), tag: itemTag(i), text: i.title, itemId: i.id }));
  const tags = sortTags(lines.map((l) => l.tag));
  const main = leadItem(items);
  if (!main) return { title: "", prose: [] as ProseBlock[], lines, tags, version: "" };
  const rest = items.filter((i) => i !== main);
  const title = main.title + (rest.length === 1 ? ` and ${lc(rest[0].title)}` : rest.length ? `, and ${rest.length} more` : "");
  const text = [main, ...rest]
    .map((i) => i.description.trim().replace(/\s+/g, " "))
    .filter(Boolean)
    .map(escapeInline)
    .join(" ");
  return { title, prose: text ? [{ kind: "p" as const, text }] : [], lines, tags, version: nextVersion(versions) };
}

/** One minor version past the highest "2.8"-style version so far: 2.9. "1.0" when there's none. */
export function nextVersion(versions: (string | null)[]): string {
  let best: number[] | null = null;
  for (const raw of versions) {
    const v = raw?.trim().replace(/^v/i, "");
    if (!v || !/^\d+(\.\d+)*$/.test(v)) continue;
    const n = v.split(".").map(Number);
    if (!best || n[0] > best[0] || (n[0] === best[0] && (n[1] ?? 0) > (best[1] ?? 0))) best = n;
  }
  return best ? `${best[0]}.${(best[1] ?? 0) + 1}` : "1.0";
}

/* ---------- hero art ---------- */

export const ART_TONES: Tone[] = ["violet", "blue", "cyan", "green", "amber", "orange", "pink", "gray"];
export const TONE_NAME: Record<Tone, string> = {
  gray: "Grey",
  violet: "Violet",
  blue: "Blue",
  cyan: "Cyan",
  green: "Green",
  amber: "Amber",
  orange: "Orange",
  pink: "Pink",
};
export const isTone = (v: unknown): v is Tone => typeof v === "string" && (ART_TONES as string[]).includes(v);

/** What the composer edits. Switching to an image keeps the colour and the shapes, so switching back is lossless. */
export type ArtState = { mode: "shapes" | "image" | "none"; color: Tone; seed: number; url: string | null };

/** Seeds 0–5 are prototype 29's hand-drawn compositions; shuffling picks a generated one. */
export const randomSeed = () => 6 + Math.floor(Math.random() * 99_000);

/** posts.art as stored. `color` and `seed` ride along on every kind (JSON, so no migration). */
export type StoredArt =
  | { kind: "shapes"; color: string; seed: number }
  | { kind: "image"; url: string; color?: string; seed?: number }
  | { kind: "none"; color?: string; seed?: number }
  | { kind: "status" }
  | { kind: "version" };

export function artToStored(a: ArtState): StoredArt {
  if (a.mode === "image" && a.url) return { kind: "image", url: a.url, color: a.color, seed: a.seed };
  if (a.mode === "none") return { kind: "none", color: a.color, seed: a.seed };
  return { kind: "shapes", color: a.color, seed: a.seed };
}

/**
 * The art for a post. Posts without art (older ones, imports) look the way the public page always drew them: the
 * release colour and composition by their place in the list (`fallback`).
 */
export function artFromStored(stored: StoredArt | null | undefined, fallback: { color: Tone; seed: number }, doneTone: Tone = "green"): ArtState {
  const s = stored as (StoredArt & { color?: unknown; seed?: unknown; url?: unknown }) | null | undefined;
  const color = isTone(s?.color) ? s.color : s?.kind === "status" ? doneTone : fallback.color;
  const seed = typeof s?.seed === "number" && Number.isFinite(s.seed) ? Math.max(0, Math.floor(s.seed)) : fallback.seed;
  if (s?.kind === "image" && typeof s.url === "string") return { mode: "image", color, seed, url: s.url };
  if (s?.kind === "none") return { mode: "none", color, seed, url: null };
  return { mode: "shapes", color, seed, url: null };
}

/**
 * Each post without its own art gets its colour and composition from its place among such posts, newest first, so
 * publishing a new post (which always has art) never repaints the older ones. `posts` are newest first.
 */
export function fallbackPlaces(posts: { id: string; art: StoredArt | null | undefined }[]): Map<string, number> {
  const out = new Map<string, number>();
  let k = 0;
  for (const p of posts) if (!p.art || p.art.kind === "status" || p.art.kind === "version") out.set(p.id, k++);
  return out;
}

/** A new post's art from the board's default (Settings → Changelog). "Shipped green" is shapes in the done colour. */
export function defaultArt(setting: "shapes" | "status" | "version" | "none", fresh: Tone, doneTone: Tone, seed: number): ArtState {
  if (setting === "none") return { mode: "none", color: fresh, seed, url: null };
  if (setting === "status") return { mode: "shapes", color: doneTone, seed, url: null };
  return { mode: "shapes", color: fresh, seed, url: null };
}
