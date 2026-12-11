"use client";

import { useEffect, useId, useRef, useState } from "react";
import { proseHtml, richBlocks, type RichNode } from "@/lib/changelog-draft";
import type { ProseBlock } from "@/lib/post-body";
import { Button, iconButtonClass } from "../../ui/Button";
import { Icon, type IconName } from "../../ui/Icon";
import { TextField } from "../../ui/TextField";
import s from "./Changelog.module.css";

/**
 * The post's text: an outlined field with a small toolbar (bold, italic, bulleted list, link), on contenteditable.
 * It keeps a tiny allow-list: whatever is typed or pasted becomes paragraphs and lists of inline Markdown
 * (changelog-draft.ts), which is what gets stored. Pasting brings plain text only. Remount it (a new `key`) to
 * replace the text from outside, e.g. after Draft with AI.
 */
export function RichText({
  initial,
  onChange,
  label,
  placeholder,
  generating,
  onToast,
}: {
  initial: ProseBlock[];
  onChange: (blocks: ProseBlock[]) => void;
  label: string;
  placeholder: string;
  generating?: boolean;
  onToast: (message: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const range = useRef<Range | null>(null);
  const [pressed, setPressed] = useState({ bold: false, italic: false, ul: false });
  const [linkOpen, setLinkOpen] = useState(false);
  const [url, setUrl] = useState("");
  const labelId = useId();

  // The starting text goes in once; after that the DOM is the editor's own.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.innerHTML = proseHtml(initial);
    try {
      document.execCommand("defaultParagraphSeparator", false, "p");
    } catch {
      // older browsers: divs, which read as paragraphs too
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- remount to replace the text
  }, []);

  useEffect(() => {
    const sync = () => {
      const el = ref.current;
      const sel = window.getSelection();
      const inside = !!el && !!sel?.rangeCount && el.contains(sel.anchorNode);
      const q = (c: string) => {
        try {
          return inside && document.queryCommandState(c);
        } catch {
          return false;
        }
      };
      setPressed({ bold: q("bold"), italic: q("italic"), ul: q("insertUnorderedList") });
    };
    document.addEventListener("selectionchange", sync);
    return () => document.removeEventListener("selectionchange", sync);
  }, []);

  const changed = () => {
    const el = ref.current;
    if (!el) return;
    if (!el.textContent?.trim() && !el.querySelector("li")) el.innerHTML = "";
    onChange(richBlocks(toRich(el)));
  };

  const fmt = (cmd: "bold" | "italic" | "insertUnorderedList") => {
    const el = ref.current;
    if (!el) return;
    const sel = window.getSelection();
    if (!sel?.rangeCount || !el.contains(sel.anchorNode)) {
      el.focus();
      placeEnd(el);
    }
    document.execCommand(cmd);
    changed();
  };

  const openLink = () => {
    const el = ref.current;
    const sel = window.getSelection();
    if (!el || !sel?.rangeCount || sel.isCollapsed || !el.contains(sel.anchorNode)) {
      onToast("Select a few words first, then add the link.");
      return;
    }
    range.current = sel.getRangeAt(0).cloneRange();
    setUrl("");
    setLinkOpen(true);
  };

  const applyLink = () => {
    const el = ref.current;
    const r = range.current;
    setLinkOpen(false);
    const u = url.trim();
    if (!el || !r || !u) return;
    el.focus();
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(r);
    document.execCommand("createLink", false, /^(https?:|mailto:|\/)/i.test(u) ? u : `https://${u}`);
    changed();
  };

  const tools: ["bold" | "italic" | "ul" | "link", IconName, string, boolean | null][] = [
    ["bold", "format_bold", "Bold", pressed.bold],
    ["italic", "format_italic", "Italic", pressed.italic],
    ["ul", "format_list_bulleted", "Bulleted list", pressed.ul],
    ["link", "link", "Link", null],
  ];
  const run = (k: (typeof tools)[number][0]) => (k === "link" ? openLink() : fmt(k === "ul" ? "insertUnorderedList" : k));

  return (
    <div className={s.rteWrap}>
      <div className={s.rteBar} role="toolbar" aria-label="Formatting">
        <span className={s.rteLbl} id={labelId}>
          {label}
        </span>
        {tools.map(([k, icon, name, on]) => (
          <button
            key={k}
            type="button"
            className={iconButtonClass(s.fmt)}
            aria-label={name}
            title={name}
            aria-pressed={on === null ? undefined : on}
            aria-haspopup={on === null ? "dialog" : undefined}
            aria-expanded={on === null ? linkOpen : undefined}
            onMouseDown={(e) => e.preventDefault()} // keep the text selection
            onClick={() => run(k)}
          >
            <Icon name={icon} />
          </button>
        ))}
      </div>
      {linkOpen && (
        <div
          className={s.lnk}
          role="dialog"
          aria-label="Add a link"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              setLinkOpen(false);
              ref.current?.focus();
            }
          }}
        >
          <TextField
            className={s.field}
            label="Link address"
            type="url"
            placeholder="https://example.com/help"
            autoComplete="off"
            autoFocus
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                applyLink();
              }
            }}
          />
          <Button variant="filled" size="sm" onClick={applyLink}>
            Add
          </Button>
        </div>
      )}
      <div
        ref={ref}
        className={`${s.rte} ${generating ? s.isGen : ""}`}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-labelledby={labelId}
        data-placeholder={placeholder}
        data-f="body"
        onInput={changed}
        onPaste={(e) => {
          e.preventDefault();
          document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
        }}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && (e.key === "b" || e.key === "i")) {
            e.preventDefault();
            fmt(e.key === "b" ? "bold" : "italic");
          }
        }}
      />
    </div>
  );
}

function placeEnd(el: HTMLElement) {
  const r = document.createRange();
  r.selectNodeContents(el);
  r.collapse(false);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(r);
}

/** The editor's DOM as plain data for richBlocks(). */
function toRich(el: Node): RichNode[] {
  return [...el.childNodes].flatMap((n): RichNode[] => {
    if (n.nodeType === Node.TEXT_NODE) return [{ text: n.textContent ?? "" }];
    if (n.nodeType !== Node.ELEMENT_NODE) return [];
    const e = n as HTMLElement;
    // execCommand("bold") may write <span style="font-weight: bold"> in some browsers
    const tag = e.tagName === "SPAN" && /bold|[6-9]00/.test(e.style.fontWeight) ? "b" : e.tagName === "SPAN" && e.style.fontStyle === "italic" ? "i" : e.tagName;
    return [{ tag, href: e.getAttribute("href"), children: toRich(e) }];
  });
}
