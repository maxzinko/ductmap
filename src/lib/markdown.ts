/**
 * The light Markdown item descriptions use: paragraphs, "-" and "1." lists, **bold** and _italic_. The roadmap
 * editor writes it (src/components/admin/roadmap/model.ts); the public item detail shows it.
 * Everything is escaped first, so the only HTML out is p, br, ul, ol, li, strong and em.
 */

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** **bold**, __bold__, *italic*, _italic_ inside one line, as escaped HTML. */
export function inlineHtml(text: string): string {
  return esc(text)
    .replace(/(\*\*|__)(?=\S)([^*_]*?\S)\1/g, "<strong>$2</strong>")
    .replace(/(^|[\s(>])(\*|_)(?=\S)([^*_]*?\S)\2(?=$|[\s).,!?;:<])/g, "$1<em>$3</em>");
}

export type Block = { kind: "p"; lines: string[] } | { kind: "ul" | "ol"; items: string[] };

export function blocks(md: string): Block[] {
  const out: Block[] = [];
  for (const raw of md.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    const ul = /^[-*]\s+(.*)$/.exec(line);
    const ol = /^\d+[.)]\s+(.*)$/.exec(line);
    const last = out[out.length - 1];
    if (ul || ol) {
      const kind = ul ? "ul" : "ol";
      const text = (ul ?? ol)![1];
      if (last && last.kind === kind) last.items.push(text);
      else out.push({ kind, items: [text] });
    } else if (line) {
      if (last && last.kind === "p" && last.lines.length) last.lines.push(line);
      else out.push({ kind: "p", lines: [line] });
    } else if (last && last.kind === "p") {
      out.push({ kind: "p", lines: [] }); // a blank line ends the paragraph
    }
  }
  return out.filter((b) => (b.kind === "p" ? b.lines.length > 0 : b.items.length > 0));
}

/** The editor's HTML for a description. */
export function mdToHtml(md: string): string {
  return blocks(md)
    .map((b) =>
      b.kind === "p" ? `<p>${b.lines.map(inlineHtml).join("<br>")}</p>` : `<${b.kind}>${b.items.map((i) => `<li>${inlineHtml(i)}</li>`).join("")}</${b.kind}>`,
    )
    .join("");
}

