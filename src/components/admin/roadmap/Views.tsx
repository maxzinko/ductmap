"use client";

import { useState, type CSSProperties } from "react";
import { KIND_SHAPE } from "@/lib/shapes";
import { buttonClass, iconButtonClass } from "../../ui/Button";
import { TypeChip } from "../../ui/Chips";
import chips from "../../ui/Chips.module.css";
import { Icon } from "../../ui/Icon";
import { Menu, MenuItem, MenuLabel } from "../../ui/Menu";
import { Deco } from "../../ui/Shapes";
import { StatusGlyph } from "../../ui/StatusGlyph";
import { InlineEmpty } from "../States";
import { useRoadmap } from "./context";
import { timelineColumn, timelineColumns, targetLabel, type AdminItem, type AdminStatus } from "./model";
import { CardMenu, Handle, HiddenTag, ItemLink, KIND_SAY, plural, QuickAdd, StatusMenuChip, TeamChip, VotesChip, When } from "./parts";
import s from "./Roadmap.module.css";

const byStatus = (items: AdminItem[], id: string) => items.filter((i) => i.statusId === id);

function emptyLine(filtered: boolean) {
  return filtered ? "Nothing here matches" : "Drop an item here, or add one below";
}

function useArrive(id: string) {
  const { arrived } = useRoadmap();
  return arrived === id ? ` ${s.settle}` : "";
}

/* ---------- Blocks: the public page's colour blocks, with edit affordances ---------- */

export function BlocksView({ items, filtered }: { items: AdminItem[]; filtered: boolean }) {
  const { data } = useRoadmap();
  const n = data.statuses.length;
  return (
    <div className={s.panels} data-cols={n} style={{ "--cols": n } as CSSProperties}>
      {data.statuses.map((st) => {
        const col = byStatus(items, st.id);
        return (
          <section key={st.id} className={s.panel} data-tone={st.tone} data-morph="" data-drop={`s:${st.id}`} aria-labelledby={`ph-${st.id}`}>
            <Deco shape={KIND_SHAPE[st.kind]} className={s.panelDeco} />
            <header className={s.panelHead}>
              <div className={s.panelN} aria-hidden="true">
                {col.length}
              </div>
              <h2 className={s.panelName} id={`ph-${st.id}`}>
                <StatusGlyph kind={st.kind} size={20} className={s.glyph} />
                <span>{st.label}</span>
                <span className="sr">, {plural(col.length, "item")}</span>
              </h2>
              <p className={s.panelSay}>{KIND_SAY[st.kind]}</p>
              {st.hidden && <HiddenTag />}
            </header>
            {col.length ? (
              <ul className={s.cards}>
                {col.map((i) => (
                  <BlockCard key={i.id} item={i} />
                ))}
              </ul>
            ) : (
              <InlineEmpty className={s.pEmpty}>{emptyLine(filtered)}</InlineEmpty>
            )}
            <QuickAdd statusId={st.id} id={`qa-${st.id}`} />
          </section>
        );
      })}
    </div>
  );
}

function BlockCard({ item }: { item: AdminItem }) {
  const arrive = useArrive(item.id);
  return (
    <li className={`${s.card} ${s.dg} sl sl--soft${arrive}`} data-drag-id={item.id}>
      <div className={s.cardRow}>
        <Handle />
        <h3 className={s.cardT}>
          <ItemLink item={item} />
        </h3>
        <CardMenu item={item} />
      </div>
      <div className={s.cardFoot}>
        <div className={s.meta}>
          <TypeChip type={item.type} />
          {item.visibility === "team" && <TeamChip />}
          <When item={item} />
        </div>
        <VotesChip item={item} />
      </div>
    </li>
  );
}

/* ---------- List: compact rows grouped by status ---------- */

export function ListView({ items, filtered }: { items: AdminItem[]; filtered: boolean }) {
  const { data } = useRoadmap();
  return (
    <div className={s.gl}>
      {data.statuses.map((st) => {
        const col = byStatus(items, st.id);
        return (
          <section key={st.id} className={s.grp} data-tone={st.tone} data-morph="" data-drop={`s:${st.id}`} aria-labelledby={`gh-${st.id}`}>
            <Deco shape={KIND_SHAPE[st.kind]} className={s.grpDeco} />
            <header className={s.grpHead}>
              <h2 id={`gh-${st.id}`}>
                <StatusGlyph kind={st.kind} size={20} className={s.glyph} />
                <span>{st.label}</span>
                <span className="sr">, {plural(col.length, "item")}</span>
              </h2>
              <span className={s.grpN} aria-hidden="true">
                {col.length}
              </span>
              <span className={s.grpSay}>{KIND_SAY[st.kind]}</span>
              {st.hidden && <HiddenTag />}
            </header>
            {col.length ? (
              <ul className={s.rows}>
                {col.map((i) => (
                  <ListRow key={i.id} item={i} />
                ))}
              </ul>
            ) : (
              <InlineEmpty className={s.pEmpty}>{emptyLine(filtered)}</InlineEmpty>
            )}
            <QuickAdd statusId={st.id} id={`qa-l-${st.id}`} />
          </section>
        );
      })}
    </div>
  );
}

function ListRow({ item }: { item: AdminItem }) {
  const { areaById } = useRoadmap();
  const arrive = useArrive(item.id);
  const area = item.areaId ? areaById.get(item.areaId)?.name : null;
  return (
    <li className={`${s.row} ${s.dg} sl sl--soft${arrive}`} data-drag-id={item.id}>
      <Handle />
      <span className={s.vc} aria-hidden="true">
        <Icon name="shift" />
        <b>{item.votes}</b>
      </span>
      <div className={s.rowMain}>
        <h3 className={s.rowT}>
          <ItemLink item={item} />
        </h3>
        <div className={s.meta}>
          <span className="sr">{plural(item.votes, "vote")}, </span>
          <TypeChip type={item.type} />
          {area && <span>{area}</span>}
          {item.visibility === "team" && <TeamChip />}
          <When item={item} className={s.mTgt} />
        </div>
      </div>
      <span className={s.rowTgt} aria-hidden="true">
        <When item={item} />
        {!item.shippedOn && !targetLabel({ kind: item.targetKind, value: item.targetValue }) && (
          <span className={s.none}>
            <Icon name="calendar_month" />
            No target
          </span>
        )}
      </span>
      <StatusMenuChip item={item} />
      <CardMenu item={item} />
    </li>
  );
}

/* ---------- Timeline: lanes by status, columns by target, an unscheduled tray ---------- */

export function TimelineView({ items }: { items: AdminItem[] }) {
  const { data } = useRoadmap();
  const cols = timelineColumns(data.today);
  const colOf = (i: AdminItem) => timelineColumn({ kind: i.targetKind, value: i.targetValue }, data.today);
  const lanes = data.statuses.filter((st) => st.kind !== "done");
  const doneSts = data.statuses.filter((st) => st.kind === "done");
  const doneIds = new Set(doneSts.map((st) => st.id));
  const unscheduled = items.filter((i) => !doneIds.has(i.statusId) && !colOf(i));

  return (
    <>
      <div className={s.tlScroll} role="region" aria-label="Timeline" tabIndex={-1} data-tl-scroll="">
        <div className={s.tl}>
          <div className={s.tlHc}>
            <b>Status</b>
            <small>Target, left to right</small>
          </div>
          {cols.map((c) => (
            <div key={c.key} className={`${s.tlHc} ${c.now ? s.now : ""}`}>
              <b>{c.label}</b>
              <small>{c.sub}</small>
            </div>
          ))}
          {lanes.map((st) => {
            const lane = byStatus(items, st.id);
            const sched = lane.filter(colOf);
            const un = lane.length - sched.length;
            const em = sched.length ? "" : ` ${s.tlEmpty}`;
            return [
              <div key={`l-${st.id}`} className={`${s.tlLab}${em}`} data-tone={st.tone}>
                <span className={s.tlN} aria-hidden="true">
                  {sched.length}
                </span>
                <h2>
                  <StatusGlyph kind={st.kind} size={18} className={s.glyph} />
                  <span>{st.label}</span>
                </h2>
                <small>{un ? `${un} more in Unscheduled` : KIND_SAY[st.kind]}</small>
                {st.hidden && <HiddenTag />}
              </div>,
              ...cols.map((c, k) => (
                <div
                  key={`${st.id}-${c.key}`}
                  className={`${s.tlCell}${em}${k === cols.length - 1 ? ` ${s.last}` : ""}`}
                  data-tone={st.tone}
                  data-drop={`c:${st.id}|${c.key}`}
                  aria-label={`${st.label}, ${c.label}`}
                >
                  {sched
                    .filter((i) => colOf(i) === c.key)
                    .map((i) => (
                      <TimelineCard key={i.id} item={i} />
                    ))}
                </div>
              )),
            ];
          })}
          {doneSts.map((st) => (
            <DoneStrip key={st.id} status={st} items={byStatus(items, st.id)} />
          ))}
        </div>
      </div>
      <Tray items={unscheduled} />
    </>
  );
}

function DoneStrip({ status, items }: { status: AdminStatus; items: AdminItem[] }) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, 3);
  return (
    <>
      <div className={`${s.tlLab} ${s.stripLab}`} data-tone={status.tone}>
        <span className={s.tlN} aria-hidden="true">
          {items.length}
        </span>
        <h2>
          <StatusGlyph kind={status.kind} size={18} className={s.glyph} />
          <span>{status.label}</span>
          <span className="sr">, {plural(items.length, "item")}</span>
        </h2>
      </div>
      <div className={s.strip} data-tone={status.tone} data-drop={`s:${status.id}`}>
        <span className={s.tlSum}>{items.length ? "Latest" : "Nothing shipped yet"}</span>
        {shown.map((i) => (
          <TimelineCard key={i.id} item={i} strip />
        ))}
        {items.length > 3 && (
          <button type="button" className={buttonClass("text", "sm")} aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? "Show fewer" : `+ ${items.length - 3} more`}
          </button>
        )}
        <span className={s.tlSum} style={{ marginLeft: "auto" }}>
          Drop here to ship it
        </span>
      </div>
    </>
  );
}

function TimelineCard({ item, inTray, strip }: { item: AdminItem; inTray?: boolean; strip?: boolean }) {
  const { statusById, data } = useRoadmap();
  const arrive = useArrive(item.id);
  const st = statusById.get(item.statusId);
  const cls = `${s.tlc} ${s.dg} sl sl--soft${arrive}`;
  if (strip)
    return (
      <div className={cls} data-drag-id={item.id}>
        <h3 className={s.tlcT}>
          <ItemLink item={item} />
        </h3>
        <span className={s.meta}>
          <When item={item} />
        </span>
        <CardMenu item={item} />
      </div>
    );
  // Only what the column doesn't already say: the month inside a quarter column, the full target under Later.
  const t = { kind: item.targetKind, value: item.targetValue };
  const col = timelineColumn(t, data.today);
  const sub = col?.startsWith("q:") && t.kind === "month" ? targetLabel(t).split(" ")[0] : col === "later" ? targetLabel(t) : "";
  return (
    <div className={cls} data-drag-id={item.id}>
      <div className={s.tlcRow}>
        <Handle />
        <h3 className={s.tlcT}>
          <ItemLink item={item} />
        </h3>
        <CardMenu item={item} />
      </div>
      <div className={s.meta}>
        <VotesChip item={item} />
        {inTray && st && (
          <span className={chipSmall} data-tone={st.tone}>
            <StatusGlyph kind={st.kind} className={s.glyph} />
            <span>{st.label}</span>
          </span>
        )}
        {item.type === "bug" && <TypeChip type="bug" />}
        {item.visibility === "team" && <TeamChip />}
        {sub && !inTray && (
          <span>
            <Icon name="calendar_month" />
            {sub}
          </span>
        )}
      </div>
    </div>
  );
}

const chipSmall = `${chips.schip} ${chips.small}`;

/** Items with no target yet, and a quick add with a status picker. */
function Tray({ items }: { items: AdminItem[] }) {
  const { data, statusById } = useRoadmap();
  const firstBacklog = data.statuses.find((st) => st.kind === "backlog")?.id ?? data.statuses[0]?.id;
  const [pick, setPick] = useState<string | null>(null);
  const qs = pick && statusById.has(pick) ? pick : firstBacklog;
  const st = statusById.get(qs);
  const sorted = [...items].sort((a, b) => b.votes - a.votes);
  return (
    <section className={`${s.panel} ${s.tray}`} data-tone="gray" data-morph="" data-drop="tray" aria-labelledby="tray-h">
      <Deco shape={["cookie9", "flower"]} className={s.panelDeco} />
      <header className={s.panelHead}>
        <div className={s.panelN} aria-hidden="true">
          {items.length}
        </div>
        <h2 className={s.panelName} id="tray-h">
          Unscheduled<span className="sr">, {plural(items.length, "item")}</span>
        </h2>
        <p className={s.panelSay}>No target yet. Drag one onto the timeline to schedule it, or set a target in the editor.</p>
      </header>
      {items.length ? (
        <ul className={s.trayCards}>
          {sorted.map((i) => (
            <li key={i.id}>
              <TimelineCard item={i} inTray />
            </li>
          ))}
        </ul>
      ) : (
        <InlineEmpty className={s.pEmpty}>Everything has a target. Nice.</InlineEmpty>
      )}
      {st && (
        <div className={s.qaRow}>
          <QuickAdd statusId={st.id} id="qa-tray" placeholder="Add an item, press Enter" />
          <Menu
            label="Status for new items"
            trigger={(p) => (
              <button {...p} type="button" className={`${chips.schip} ${chips.btn} ${s.qaSt} sl`} data-tone={st.tone} aria-label={`New items go to ${st.label}. Change`}>
                <StatusGlyph kind={st.kind} className={s.glyph} />
                <span>{st.label}</span>
                <Icon name="expand_more" size={18} />
              </button>
            )}
          >
            <MenuLabel>New items go to</MenuLabel>
            {data.statuses
              .filter((x) => x.kind !== "done")
              .map((x) => (
                <MenuItem key={x.id} icon={<StatusGlyph kind={x.kind} size={20} />} tone={x.tone} checked={x.id === st.id} onSelect={() => setPick(x.id)}>
                  {x.label}
                </MenuItem>
              ))}
          </Menu>
        </div>
      )}
    </section>
  );
}

/* ---------- archived items ---------- */

export function Archived({ items }: { items: AdminItem[] }) {
  const { statusById, restore, remove } = useRoadmap();
  const [open, setOpen] = useState(false);
  if (!items.length) return null;
  return (
    <section className={s.arch} aria-label="Archived items">
      <button type="button" className={buttonClass("text")} aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="archive" />
        Archived · {items.length}
      </button>
      {open && (
        <ul className={s.archList}>
          {items.map((i) => (
            <li key={i.id}>
              <span className={s.archT}>
                {i.title}
                <small>
                  {statusById.get(i.statusId)?.label} · {i.type === "bug" ? "Bug" : "Feature"}
                </small>
              </span>
              <button type="button" className={buttonClass("soft", "sm")} data-tone="gray" onClick={() => restore(i)}>
                <Icon name="unarchive" />
                Restore
              </button>
              <button type="button" className={iconButtonClass()} aria-label={`Delete “${i.title}” for good`} onClick={() => remove(i)}>
                <Icon name="delete" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
