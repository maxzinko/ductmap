"use client";

import { useState, type ReactNode } from "react";
import { shortDate, longDate } from "@/lib/format";
import { iconButtonClass } from "../../ui/Button";
import chips from "../../ui/Chips.module.css";
import { Icon } from "../../ui/Icon";
import { Menu, MenuItem, MenuLabel, MenuSeparator } from "../../ui/Menu";
import { StatusGlyph } from "../../ui/StatusGlyph";
import { useRoadmap } from "./context";
import { mailKind, targetLabel, targetLong, type AdminItem } from "./model";
import s from "./Roadmap.module.css";

export const KIND_SAY = { backlog: "Ideas, not scheduled yet", planned: "Scheduled, not started", progress: "Being built right now", done: "Live. Voters got an email" } as const;
const KIND_MEANING = { backlog: "Not scheduled yet", planned: "Scheduled, not started", progress: "Being built now", done: "Shipped and live" } as const;

export const plural = (n: number, w: string, ws = `${w}s`) => `${n} ${n === 1 ? w : ws}`;

/** The drag handle. Mouse drags the whole card; touch and pen drag by this. */
export function Handle() {
  return (
    <span className={s.dh} data-handle="" aria-hidden="true" title="Drag to move">
      <Icon name="drag_indicator" />
    </span>
  );
}

/** The title as a button that opens the editor (its ::after covers the card). */
export function ItemLink({ item }: { item: AdminItem }) {
  const { edit } = useRoadmap();
  return (
    <button type="button" className={s.link} data-edit={item.id} onClick={() => edit(item.id)}>
      {item.title}
    </button>
  );
}

export function TeamChip() {
  return (
    <span className={s.team}>
      <Icon name="lock" fill size={16} />
      <span>Team only</span>
    </span>
  );
}

export function HiddenTag() {
  return (
    <span className={s.hidTag}>
      <Icon name="visibility_off" />
      Hidden from public
    </span>
  );
}

/** Shipped date for shipped items, else the target. */
export function When({ item, className }: { item: AdminItem; className?: string }) {
  const { statusById } = useRoadmap();
  const done = statusById.get(item.statusId)?.kind === "done";
  if (done && item.shippedOn)
    return (
      <span className={className} title={`Shipped ${longDate(item.shippedOn)}`}>
        <Icon name="check" />
        {shortDate(item.shippedOn)}
      </span>
    );
  const t = { kind: item.targetKind, value: item.targetValue };
  const label = targetLabel(t);
  if (!label) return null;
  return (
    <span className={className} title={`Target: ${targetLong(t)}`}>
      <Icon name={t.kind === "soon" ? "schedule" : "calendar_month"} />
      {label}
    </span>
  );
}

export function VotesChip({ item }: { item: AdminItem }) {
  return (
    <span className={s.vchip} title={plural(item.votes, "vote")}>
      <Icon name="shift" />
      {item.votes}
      <span className="sr"> votes</span>
    </span>
  );
}

/** "Move to" a status, as menu items. */
function MoveItems({ item }: { item: AdminItem }) {
  const { data, statusById, move } = useRoadmap();
  const from = statusById.get(item.statusId)?.kind ?? "backlog";
  return (
    <>
      <MenuLabel>Move to</MenuLabel>
      {data.statuses.map((st) => {
        const cur = st.id === item.statusId;
        const mails = !!mailKind(from, st.kind) && item.votes > 0;
        return (
          <MenuItem
            key={st.id}
            icon={<StatusGlyph kind={st.kind} size={20} />}
            tone={st.tone}
            checked={cur}
            description={cur ? "Current status" : mails ? `Emails ${plural(item.votes, "voter")}, you can skip it` : st.hidden ? "Hidden from public" : KIND_MEANING[st.kind]}
            onSelect={() => !cur && move(item, st.id)}
          >
            {st.label}
          </MenuItem>
        );
      })}
    </>
  );
}

/** The ⋮ menu on every card: move to a status, move up or down, edit, archive, delete. */
export function CardMenu({ item }: { item: AdminItem }) {
  const { column, nudge, edit, archive, remove } = useRoadmap();
  const col = column(item.statusId);
  const k = col.findIndex((i) => i.id === item.id);
  return (
    <Menu
      label={`Actions for “${item.title}”`}
      trigger={(p) => (
        <button {...p} type="button" className={iconButtonClass(s.more)} aria-label={`Actions for “${item.title}”`}>
          <Icon name="more_vert" />
        </button>
      )}
    >
      <MoveItems item={item} />
      <MenuSeparator />
      {k > 0 && (
        <MenuItem icon="arrow_upward" onSelect={() => nudge(item, -1)}>
          Move up
        </MenuItem>
      )}
      {k >= 0 && k < col.length - 1 && (
        <MenuItem icon="arrow_downward" onSelect={() => nudge(item, 1)}>
          Move down
        </MenuItem>
      )}
      <MenuItem icon="edit" onSelect={() => edit(item.id)}>
        Edit
      </MenuItem>
      <MenuItem icon="archive" onSelect={() => archive(item)}>
        Archive
      </MenuItem>
      <MenuItem icon="delete" danger onSelect={() => remove(item)}>
        Delete
      </MenuItem>
    </Menu>
  );
}

/** The status chip on a List row: a button that opens "Move to". */
export function StatusMenuChip({ item }: { item: AdminItem }) {
  const { statusById } = useRoadmap();
  const st = statusById.get(item.statusId);
  if (!st) return null;
  return (
    <Menu
      label="Change status"
      trigger={(p) => (
        <button {...p} type="button" className={`${chipClass} ${s.schipBtn} sl`} data-tone={st.tone} aria-label={`Status: ${st.label}. Change status`}>
          <StatusGlyph kind={st.kind} className={s.glyph} />
          <span>{st.label}</span>
          <Icon name="expand_more" size={18} />
        </button>
      )}
    >
      <MoveItems item={item} />
    </Menu>
  );
}

/** Status chip styling from the shared chips, as a class list (the chip is a menu trigger here). */
const chipClass = `${chips.schip} ${chips.btn}`;

/** Quick add: a title and Enter, in any status. "bug: …" adds a bug. */
export function QuickAdd({ statusId, placeholder, id, big }: { statusId: string; placeholder?: string; id: string; big?: boolean }) {
  const { statusById, quickAdd } = useRoadmap();
  const [value, setValue] = useState("");
  const [bad, setBad] = useState(false);
  const label = statusById.get(statusId)?.label ?? "";
  return (
    <form
      className={s.qa}
      autoComplete="off"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (quickAdd(statusId, value)) setValue("");
        else setBad(true);
      }}
    >
      <Icon name="add" />
      <label className="sr" htmlFor={id}>
        Add an item to {label}
      </label>
      <input
        id={id}
        value={value}
        maxLength={90}
        placeholder={placeholder ?? `Add to ${label}`}
        enterKeyHint="done"
        aria-invalid={bad || undefined}
        style={big ? { height: 56, fontSize: 16 } : undefined}
        onChange={(e) => {
          setValue(e.target.value);
          setBad(false);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape" && value) {
            e.preventDefault();
            setValue("");
          }
        }}
      />
      <span className={s.qaK} aria-hidden="true">
        <Icon name="keyboard_return" />
        Enter
      </span>
    </form>
  );
}

export function Sr({ children }: { children: ReactNode }) {
  return <span className="sr">{children}</span>;
}
