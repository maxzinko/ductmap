import type { ReactNode } from "react";
import { parseInline, type Inline, type ProseBlock } from "@/lib/post-body";

/** A post's story: paragraphs and bulleted lists with bold, italic and links (inline Markdown, post-body.ts). */
export function Prose({ blocks, className }: { blocks: ProseBlock[]; className?: string }) {
  if (!blocks.length) return null;
  return (
    <div className={className}>
      {blocks.map((b, k) =>
        b.kind === "p" ? (
          <p key={k}>{inline(parseInline(b.text))}</p>
        ) : (
          <ul key={k}>
            {b.items.map((t, j) => (
              <li key={j}>{inline(parseInline(t))}</li>
            ))}
          </ul>
        ),
      )}
    </div>
  );
}

function inline(nodes: Inline[]): ReactNode {
  return nodes.map((n, k) => {
    if (n.t === "text") return n.v;
    if (n.t === "b") return <b key={k}>{inline(n.c)}</b>;
    if (n.t === "i") return <i key={k}>{inline(n.c)}</i>;
    if (n.t !== "a") return null;
    const external = /^(https?:)/i.test(n.href);
    return (
      <a key={k} href={n.href} {...(external ? { target: "_blank", rel: "noopener nofollow" } : {})}>
        {inline(n.c)}
      </a>
    );
  });
}
