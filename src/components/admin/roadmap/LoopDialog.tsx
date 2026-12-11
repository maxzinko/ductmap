"use client";

import { useId, useState } from "react";
import { Button, iconButtonClass } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { Icon } from "../../ui/Icon";
import { StatusGlyph } from "../../ui/StatusGlyph";
import { TextField } from "../../ui/TextField";
import { LoopCard } from "./LoopCard";
import { sameTarget, targetLabel, type AdminItem, type AdminStatus, type RoadmapData, type Target } from "./model";
import e from "./Editor.module.css";

/**
 * Moving an item to Planned (out of the backlog) or Shipped by drag or menu asks first (prototype 32): the move, the
 * ship date for Shipped, who hears about it, the email, and a switch to skip it this time.
 */
export function LoopDialog({
  open,
  item,
  from,
  to,
  target,
  data,
  onCancel,
  onClosed,
  onGo,
}: {
  open: boolean;
  item: AdminItem;
  from: AdminStatus;
  to: AdminStatus;
  /** A new target that comes with the move (a drop on the timeline). */
  target: Target | null;
  data: RoadmapData;
  onCancel: () => void;
  onClosed: () => void;
  onGo: (notify: boolean, shippedOn: string | null) => void;
}) {
  const ids = useId();
  const [notify, setNotify] = useState(true);
  const [preview, setPreview] = useState(false);
  const [date, setDate] = useState(item.shippedOn ?? data.today);
  const done = to.kind === "done";
  const own = { kind: item.targetKind, value: item.targetValue };
  const newTarget = target && !sameTarget(target, own) ? target : null;
  const verb = done ? "Ship it" : "Move";
  return (
    <Dialog open={open} onClose={onCancel} onClosed={onClosed} labelledBy={`${ids}-h`}>
      <div className={e.step}>
        <button type="button" className={`${iconButtonClass()} ${e.closeX}`} aria-label="Cancel" onClick={onCancel}>
          <Icon name="close" />
        </button>
        <div className={e.stepH}>
          <span className={e.typeBadge} data-tone={to.tone}>
            <StatusGlyph kind={to.kind} size={18} />
            {to.label}
          </span>
          <h2 id={`${ids}-h`}>{done ? `Ship “${item.title}”?` : `Move “${item.title}” to ${to.label}?`}</h2>
          <p>
            <span>{from.label}</span>
            <Icon name="chevron_right" />
            <span>{to.label}</span>
            {newTarget && <span>· {targetLabel(newTarget) || "No target"}</span>}
          </p>
        </div>
        <div className={e.stepB}>
          {done && <TextField label="Ship date" type="date" className={e.date} value={date} onChange={(ev) => setDate(ev.target.value || data.today)} />}
          <LoopCard
            item={item}
            to={to}
            title={item.title}
            target={newTarget ?? own}
            notify={notify}
            onNotify={() => setNotify(!notify)}
            preview={preview}
            onPreview={() => setPreview(!preview)}
            data={data}
          />
        </div>
        <div className={e.stepF}>
          <Button variant="text" onClick={onCancel}>
            Cancel
          </Button>
          <Button variant="strong" data-tone={to.tone} autoFocus onClick={() => onGo(notify, done ? date : null)}>
            {notify && item.votes ? `${verb} and email ${item.votes}` : verb}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
