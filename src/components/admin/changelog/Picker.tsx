"use client";

import { useState } from "react";
import { itemTag, sinceOrder, type ShippedItem } from "@/lib/changelog-draft";
import { shortDate } from "@/lib/format";
import { NOTE_TAG } from "@/lib/view";
import { buttonClass } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import { StatusGlyph } from "../../ui/StatusGlyph";
import { plural } from "./bits";
import s from "./Changelog.module.css";

/**
 * Shipped items as check rows, grouped: "Since your last post" (shipped after it and not in another post yet), then
 * "Earlier", folded away until asked for (or when one of them is picked).
 */
export function Picker({
  items,
  since,
  picked,
  lastDate,
  selfId,
  onToggle,
}: {
  items: ShippedItem[];
  /** Ids in "Since your last post", in order. */
  since: string[];
  picked: string[];
  lastDate: string | null;
  /** The post being edited: its own links don't count as "in another post". */
  selfId: string | null;
  onToggle: (id: string) => void;
}) {
  const sinceSet = new Set(since);
  const first = since.map((id) => items.find((i) => i.id === id)).filter((i): i is ShippedItem => !!i);
  const earlier = items.filter((i) => !sinceSet.has(i.id));
  const [open, setOpen] = useState(false);
  const showEarlier = open || !first.length || earlier.some((i) => picked.includes(i.id));

  const row = (i: ShippedItem) => {
    const on = picked.includes(i.id);
    const t = NOTE_TAG[itemTag(i)];
    const other = i.inPost && i.inPost.id !== selfId ? i.inPost : null;
    return (
      <button key={i.id} type="button" className={`${s.pk} sl`} role="checkbox" aria-checked={on} data-tone={i.tone} onClick={() => onToggle(i.id)} data-pick={i.id}>
        <span className={s.pkIc}>
          <StatusGlyph kind="done" />
        </span>
        <span>
          <span className={s.pkT}>{i.title}</span>
          <span className={s.pkS}>
            <span className={s.lnTag} data-tone={t.tone}>
              {t.label}
            </span>
            {[i.shippedOn ? `Shipped ${shortDate(i.shippedOn)}` : "Not shipped", plural(i.votes, "voter"), other ? `in “${other.title}”` : ""].filter(Boolean).join(" · ")}
          </span>
        </span>
        <span className={s.pkV}>
          <Icon name={on ? "check_box" : "check_box_outline_blank"} fill={on} />
        </span>
      </button>
    );
  };

  if (!items.length) return <p className={s.hint}>Nothing has shipped yet. Move an item to the done column on the roadmap first.</p>;
  return (
    <div>
      {first.length > 0 && (
        <>
          <div className={s.pkG}>Since your last post{lastDate ? ` · ${shortDate(lastDate)}` : ""}</div>
          <div className={s.picks} role="group" aria-label="Shipped since your last post">
            {first.map(row)}
          </div>
        </>
      )}
      {earlier.length > 0 &&
        (showEarlier ? (
          <>
            <div className={s.pkG}>{first.length ? "Earlier" : "Shipped"}</div>
            <div className={s.picks} role="group" aria-label="Shipped earlier">
              {earlier.map(row)}
            </div>
          </>
        ) : (
          <button
            type="button"
            className={buttonClass("text", "md", s.moreBtn)}
            onClick={(e) => {
              const box = e.currentTarget.parentElement;
              setOpen(true);
              requestAnimationFrame(() => box?.querySelectorAll<HTMLElement>("[data-pick]")[first.length]?.focus());
            }}
          >
            <Icon name="expand_more" />
            Show {plural(earlier.length, "earlier item")}
          </button>
        ))}
    </div>
  );
}

/** Ids shipped after the last published post and not in another published or scheduled post, in "since" order. */
export function sinceIds(items: ShippedItem[], lastDate: string | null, selfId: string | null): string[] {
  return sinceOrder(items.filter((i) => i.shippedOn && (!lastDate || i.shippedOn > lastDate) && !(i.inPost && i.inPost.id !== selfId))).map((i) => i.id);
}
