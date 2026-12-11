/**
 * Changelog posts are Markdown. The public page shows them the way prototype 29 does: the story as prose (paragraphs
 * and bulleted lists, with **bold**, *italic* and [links](https://…)), then the release notes as a list where
 * "New: …", "Improved: …" and "Fixed: …" get a coloured tag.
 *
 * A list counts as release notes when any of its items is tagged; an untagged list is part of the prose. The
 * composer (prototype 33) writes exactly this subset: prose first, a blank line, then one "- New: …" line per note.
 * Other Markdown shows as plain text.
 */

export type NoteTag = "new" | "improved" | "fixed";
export type Note = { tag: NoteTag | null; text: string };
export type ProseBlock = { kind: "p"; text: string } | { kind: "ul"; items: string[] };
export type PostBody = { prose: ProseBlock[]; notes: Note[] };

export const NOTE_TAGS: NoteTag[] = ["new", "improved", "fixed"];
const TAG = /^(New|Improved|Fixed):\s*(.*)$/i;
const ITEM = /^[-*+]\s+(.*)$/;

export function parsePostBody(body: string): PostBody {
  const prose: ProseBlock[] = [];
  const notes: Note[] = [];
  let para: string[] = [];
  let list: string[] = [];
  const flushPara = () => {
    if (para.length) prose.push({ kind: "p", text: para.join(" ") });
    para = [];
  };
  const flushList = () => {
    if (!list.length) return;
    if (list.some((t) => TAG.test(t))) {
      for (const raw of list) {
        const m = TAG.exec(raw);
        const text = (m ? m[2] : raw).trim();
        if (text) notes.push({ tag: m ? (m[1].toLowerCase() as NoteTag) : null, text: text.charAt(0).toUpperCase() + text.slice(1) });
      }
    } else {
      prose.push({ kind: "ul", items: list });
    }
    list = [];
  };
  for (const raw of body.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    const item = ITEM.exec(line);
    if (item) {
      flushPara();
      if (item[1].trim()) list.push(item[1].trim());
    } else if (line) {
      flushList();
      para.push(line);
    } else {
      flushPara();
      flushList();
    }
  }
  flushPara();
  flushList();
  return { prose, notes };
}

/* ---------- inline Markdown: **bold**, *italic* or _italic_, [text](url), backslash escapes ---------- */

export type Inline = { t: "text"; v: string } | { t: "b" | "i"; c: Inline[] } | { t: "a"; href: string; c: Inline[] };

/** Links may only go to the web, an email address, or a path on this site. */
export function safeHref(href: string): string | null {
  const h = href.trim();
  if (/^(https?:|mailto:)/i.test(h) || /^\/(?!\/)/.test(h) || h.startsWith("#")) return h;
  return null;
}

export function parseInline(src: string): Inline[] {
  const out: Inline[] = [];
  let text = "";
  const push = (node: Inline) => {
    if (text) out.push({ t: "text", v: text });
    text = "";
    out.push(node);
  };
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === "\\" && i + 1 < src.length && /[\\*_[\]()\-+#`]/.test(src[i + 1])) {
      text += src[i + 1];
      i += 2;
      continue;
    }
    if (ch === "*" && src[i + 1] === "*") {
      const end = findClose(src, "**", i + 2);
      if (end > i + 2) {
        push({ t: "b", c: parseInline(src.slice(i + 2, end)) });
        i = end + 2;
        continue;
      }
    }
    if (ch === "*" || ch === "_") {
      const end = findClose(src, ch, i + 1);
      if (end > i + 1 && src[i + 1] !== " ") {
        push({ t: "i", c: parseInline(src.slice(i + 1, end)) });
        i = end + 1;
        continue;
      }
    }
    if (ch === "[") {
      const close = findClose(src, "]", i + 1);
      if (close > i && src[close + 1] === "(") {
        const paren = src.indexOf(")", close + 2);
        const href = paren > 0 ? safeHref(src.slice(close + 2, paren)) : null;
        if (paren > 0 && href) {
          push({ t: "a", href, c: parseInline(src.slice(i + 1, close)) });
          i = paren + 1;
          continue;
        }
      }
    }
    text += ch;
    i++;
  }
  if (text) out.push({ t: "text", v: text });
  return out;
}

/** The next unescaped `mark` from `from`, or -1. */
function findClose(src: string, mark: string, from: number): number {
  for (let k = from; k < src.length; k++) {
    if (src[k] === "\\") {
      k++;
      continue;
    }
    if (src.startsWith(mark, k)) {
      // "**" inside an italic run is bold, not the italic's end
      if (mark === "*" && src[k + 1] === "*") {
        const end = findClose(src, "**", k + 2);
        if (end < 0) return -1;
        k = end + 1;
        continue;
      }
      return k;
    }
  }
  return -1;
}

/** Escapes text so parseInline() reads it back unchanged. */
export function escapeInline(s: string): string {
  return s.replace(/[\\*_[\]]/g, (c) => `\\${c}`).replace(/^([-+#])(?=\s)/, "\\$1");
}

/** Plain text of inline Markdown (for emails' text parts, titles, counts). */
export function inlineText(nodes: Inline[]): string {
  return nodes.map((n) => (n.t === "text" ? n.v : inlineText(n.c))).join("");
}
