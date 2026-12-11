"use client";

import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { Icon, type IconName } from "../../ui/Icon";
import { htmlToMd, mdToHtml } from "./model";
import e from "./Editor.module.css";

const TOOLS: { cmd: string; icon: IconName; label: string }[] = [
  { cmd: "bold", icon: "format_bold", label: "Bold" },
  { cmd: "italic", icon: "format_italic", label: "Italic" },
  { cmd: "insertUnorderedList", icon: "format_list_bulleted", label: "Bulleted list" },
  { cmd: "insertOrderedList", icon: "format_list_numbered", label: "Numbered list" },
];

/**
 * A light rich-text field (prototype 32): bold, italic and lists from a toolbar or Markdown shortcuts ("- " or
 * "1. " at the start of a line, **bold** or _italic_ then a space). It edits HTML but speaks Markdown: it starts from
 * `value` and reports Markdown on every change. Pasting keeps only the text.
 */
export function RichText({ value, onChange, labelledBy, placeholder }: { value: string; onChange: (md: string) => void; labelledBy: string; placeholder: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pressed, setPressed] = useState<Record<string, boolean>>({});

  // The field owns its content after the first paint; `value` only seeds it.
  const seed = useRef(value);
  useLayoutEffect(() => {
    if (ref.current) ref.current.innerHTML = mdToHtml(seed.current);
    try {
      document.execCommand("defaultParagraphSeparator", false, "p");
    } catch {
      // older engines: divs instead of paragraphs, which read back the same
    }
  }, []);

  useEffect(() => {
    const sync = () => {
      const ed = ref.current;
      const sel = getSelection();
      const inside = !!ed && !!sel?.rangeCount && ed.contains(sel.anchorNode);
      const next: Record<string, boolean> = {};
      for (const t of TOOLS) {
        try {
          next[t.cmd] = inside && document.queryCommandState(t.cmd);
        } catch {
          next[t.cmd] = false;
        }
      }
      setPressed((p) => (TOOLS.every((t) => p[t.cmd] === next[t.cmd]) ? p : next));
    };
    document.addEventListener("selectionchange", sync);
    return () => document.removeEventListener("selectionchange", sync);
  }, []);

  const report = () => {
    const ed = ref.current;
    if (!ed) return;
    // An emptied field keeps a stray <br>: clear it so the placeholder shows again.
    if (!ed.textContent?.trim() && !ed.querySelector("li")) ed.innerHTML = "";
    onChange(htmlToMd(ed));
  };

  const run = (cmd: string) => {
    const ed = ref.current;
    if (!ed) return;
    const sel = getSelection();
    if (!sel || !ed.contains(sel.anchorNode)) {
      ed.focus();
      const r = document.createRange();
      r.selectNodeContents(ed);
      r.collapse(false);
      sel?.removeAllRanges();
      sel?.addRange(r);
    }
    document.execCommand(cmd);
    report();
  };

  const onInput = (ev: FormEvent<HTMLDivElement>) => {
    shortcut(ev.nativeEvent as InputEvent, ref.current!);
    report();
  };

  return (
    <>
      <div className={e.rte}>
        <div className={e.tb} role="toolbar" aria-label="Formatting">
          {TOOLS.map((t) => (
            <button
              key={t.cmd}
              type="button"
              className="sl"
              aria-label={t.label}
              title={t.label}
              aria-pressed={!!pressed[t.cmd]}
              onMouseDown={(ev) => ev.preventDefault()} // keep the text selection
              onClick={() => run(t.cmd)}
            >
              <Icon name={t.icon} />
            </button>
          ))}
        </div>
        <div
          ref={ref}
          className={e.rteEd}
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          aria-labelledby={labelledBy}
          data-ph={placeholder}
          onInput={onInput}
          onPaste={(ev) => {
            ev.preventDefault();
            document.execCommand("insertText", false, ev.clipboardData.getData("text/plain"));
          }}
        />
      </div>
      <p className={e.rteHint}>
        Markdown works too: <code>**bold**</code> <code>_italic_</code> and <code>- </code> for a list
      </p>
    </>
  );
}

/** "- " / "* " / "1. " at the start of a line makes a list; **bold**, _italic_ or *italic* then a space formats. */
function shortcut(ev: InputEvent, ed: HTMLElement) {
  if (ev.inputType !== "insertText" || ev.data !== " ") return;
  const sel = getSelection();
  if (!sel?.rangeCount || !sel.isCollapsed) return;
  const node = sel.anchorNode;
  const off = sel.anchorOffset;
  if (!node || node.nodeType !== 3 || !ed.contains(node)) return;
  const text = node as Text;
  let block: Node | null = node.parentNode;
  while (block && block !== ed && !/^(P|DIV|LI)$/.test(block.nodeName)) block = block.parentNode;
  const head = text.data.slice(0, off).replace(/ /g, " ");
  const r0 = document.createRange();
  r0.setStart(block ?? ed, 0);
  r0.setEnd(node, off);
  const lineStart = r0.toString().replace(/ /g, " ") === head;
  if (lineStart && (head === "- " || head === "* " || head === "1. ") && block?.nodeName !== "LI") {
    const del = document.createRange();
    del.setStart(node, 0);
    del.setEnd(node, off);
    del.deleteContents();
    // keep the caret in this (maybe now empty) line, so the list wraps this line and not the one above
    const host = (block ?? ed) as HTMLElement;
    const at = document.createRange();
    if (text.data.length) at.setStart(node, 0);
    else {
      if (!host.textContent?.length && !host.querySelector("br")) host.appendChild(document.createElement("br"));
      at.setStart(host, 0);
    }
    at.collapse(true);
    sel.removeAllRanges();
    sel.addRange(at);
    document.execCommand(head === "1. " ? "insertOrderedList" : "insertUnorderedList");
    return;
  }
  const t = head.slice(0, -1);
  let tag = "strong";
  let m = /(\*\*|__)([^*_\s][^*_]*?)\1$/.exec(t);
  if (!m) {
    m = /(?:^|[\s(])(\*|_)([^*_\s][^*_]*?)\1$/.exec(t);
    tag = "em";
  }
  if (!m) return;
  const len = m[1].length * 2 + m[2].length;
  const start = off - 1 - len;
  const r = document.createRange();
  r.setStart(node, start);
  r.setEnd(node, off);
  r.deleteContents();
  const el = document.createElement(tag);
  el.textContent = m[2];
  r.insertNode(el);
  const sp = document.createTextNode("\u00a0"); // a plain space at the end of a line collapses, and typing would land in the tag
  el.parentNode!.insertBefore(sp, el.nextSibling);
  const r2 = document.createRange();
  r2.setStart(sp, 1);
  r2.collapse(true);
  sel.removeAllRanges();
  sel.addRange(r2);
}
