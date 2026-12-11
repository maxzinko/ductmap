"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { DEFAULT_STATUSES, STATUS_SUGGESTIONS } from "@/db/defaults";
import { KIND_SHAPE } from "@/lib/shapes";
import type { StatusKind, Tone } from "@/lib/view";
import { Field } from "../../../setup/bits";
import { Button } from "../../../ui/Button";
import { useConfirm } from "../../../ui/ConfirmDialog";
import { Icon } from "../../../ui/Icon";
import { ShapeIcon } from "../../../ui/Shapes";
import { StatusGlyph } from "../../../ui/StatusGlyph";
import { areaClash, moveArea, normName, plural, type AreaDraft } from "../model";
import { cx, Grp, Note, Row, settingsStyles as s, Toggle, useSettings, useSnack } from "../parts";
import { LivePreview } from "./General";

const TONES: Tone[] = ["gray", "violet", "blue", "cyan", "green", "amber", "orange", "pink"];
const MEANS: Record<StatusKind, string> = { backlog: "not scheduled yet", planned: "scheduled, not started", progress: "being built now", done: "shipped and live" };
const QUICK: Record<StatusKind, readonly string[]> = STATUS_SUGGESTIONS;
const DEFAULT = Object.fromEntries(DEFAULT_STATUSES.map((x) => [x.kind, x])) as Record<StatusKind, (typeof DEFAULT_STATUSES)[number]>;
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

export function RoadmapSection() {
  const { work, edit, saved } = useSettings();
  const [open, setOpen] = useState<string | null>(work.statuses.find((x) => x.kind === "progress")?.id ?? null);
  const isDefault = work.statuses.every((x) => x.label === DEFAULT[x.kind].label && x.color === DEFAULT[x.kind].color && !x.hidden && x.description === DEFAULT[x.kind].description);
  const snack = useSnack();

  return (
    <>
      <Grp
        title="Statuses"
        hint="Rename, recolour or hide a roadmap block. Its meaning never changes, so nothing breaks."
        act={
          <Button
            variant="text"
            size="sm"
            disabled={isDefault}
            onClick={() => {
              const before = work.statuses;
              edit((w) => {
                for (const x of w.statuses) Object.assign(x, { label: DEFAULT[x.kind].label, description: DEFAULT[x.kind].description, color: DEFAULT[x.kind].color, hidden: false });
              });
              snack.show({ message: "Statuses are back to the defaults. Save to keep it.", action: { label: "Undo", onClick: () => edit((w) => void (w.statuses = before)) } });
            }}
          >
            <Icon name="restart_alt" />
            Reset
          </Button>
        }
        raw
      >
        <ul className={s.stList}>
          {work.statuses.map((st, k) => {
            const isOpen = open === st.id;
            const sugs = [DEFAULT[st.kind].label, ...QUICK[st.kind]];
            const was = saved.statuses.find((x) => x.id === st.id);
            return (
              <li key={st.id} className={cx(s.st, isOpen && s.open, st.hidden && s.hidden)} data-tone={st.color}>
                <div className={s.stRow}>
                  <span className={s.stBlk} aria-hidden="true">
                    <ShapeIcon shape={KIND_SHAPE[st.kind]} />
                    <StatusGlyph kind={st.kind} size={20} />
                  </span>
                  <input
                    className={s.stName}
                    value={st.label}
                    maxLength={24}
                    spellCheck={false}
                    aria-label={`Name for the ${DEFAULT[st.kind].label} status`}
                    aria-invalid={!st.label.trim() || undefined}
                    onChange={(e) => edit((w) => void (w.statuses[k].label = e.target.value))}
                    onBlur={() => {
                      if (!st.label.trim()) edit((w) => void (w.statuses[k].label = was?.label ?? DEFAULT[st.kind].label));
                    }}
                  />
                  {st.hidden && <span className={s.stTag}>Hidden</span>}
                  <button
                    type="button"
                    className={s.stBtn}
                    aria-pressed={!st.hidden}
                    aria-label={`Show ${st.label} on the public roadmap`}
                    title={st.hidden ? "Hidden from visitors" : "Visible to visitors"}
                    onClick={() => edit((w) => void (w.statuses[k].hidden = !w.statuses[k].hidden))}
                  >
                    <Icon name={st.hidden ? "visibility_off" : "visibility"} fill={!st.hidden} />
                  </button>
                  <button
                    type="button"
                    className={s.stBtn}
                    aria-expanded={isOpen}
                    aria-label={`${isOpen ? "Close" : "Edit"} the colour, line and quick names for ${st.label}`}
                    onClick={() => setOpen(isOpen ? null : st.id)}
                  >
                    <Icon name="expand_more" className={s.chev} />
                  </button>
                </div>
                <p className={s.stMean}>
                  <StatusGlyph kind={st.kind} />
                  <span>
                    Means <b>{MEANS[st.kind]}</b>, whatever you call it.{st.hidden ? " Hidden blocks stay in your admin." : ""}
                  </span>
                </p>
                {isOpen && (
                  <div className={s.stMore}>
                    <div className={s.lbl}>Quick names</div>
                    <div className={s.sugs}>
                      {sugs.map((q) => (
                        <button key={q} type="button" className={cx(s.sug, "sl")} aria-pressed={q === st.label} onClick={() => edit((w) => void (w.statuses[k].label = q))}>
                          <Icon name="check" />
                          {q}
                        </button>
                      ))}
                    </div>
                    <div className={s.lbl} aria-hidden="true">
                      &nbsp;
                    </div>
                    <Field
                      id={`st-d-${st.id}`}
                      label="Line under the name"
                      className={s.desc}
                      maxLength={80}
                      placeholder={DEFAULT[st.kind].description}
                      value={st.description}
                      onChange={(e) => edit((w) => void (w.statuses[k].description = e.target.value))}
                      sup={st.description.trim() ? false : `Empty shows “${DEFAULT[st.kind].description}”`}
                    />
                    <div className={s.lbl} id={`st-c-${st.id}`}>
                      Block colour
                    </div>
                    <div className={s.swatches} role="radiogroup" aria-labelledby={`st-c-${st.id}`}>
                      {TONES.map((c) => (
                        <button
                          key={c}
                          type="button"
                          role="radio"
                          className={s.sw}
                          data-tone={c}
                          aria-checked={c === st.color}
                          aria-label={cap(c)}
                          title={cap(c)}
                          onClick={() => edit((w) => void (w.statuses[k].color = c))}
                        >
                          <span>
                            <Icon name="check" />
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </Grp>

      <Areas />

      <Grp title="What visitors see" raw>
        <div className={s.tlist}>
          <Toggle id="rm-bugs" title="Show bugs" sub="Bug fixes sit on the roadmap with a bug chip." on={work.display.showBugs} onChange={() => edit((w) => void (w.display.showBugs = !w.display.showBugs))} />
          <Toggle id="rm-votes" title="Show vote counts" sub="Hide the numbers, keep the vote button." on={work.display.showVotes} onChange={() => edit((w) => void (w.display.showVotes = !w.display.showVotes))} />
          <Toggle
            id="rm-counts"
            title="Show counts on filters"
            sub="All 23 · Features 18 · Bugs 5 on the roadmap filter."
            on={work.display.showFilterCounts}
            onChange={() => edit((w) => void (w.display.showFilterCounts = !w.display.showFilterCounts))}
          />
        </div>
      </Grp>

      <Grp title="Preview">
        <Row>
          <LivePreview />
        </Row>
      </Grp>
    </>
  );
}

/**
 * Areas: the optional grouping on roadmap items. Rename in place, reorder (drag the handle or the arrows), add,
 * delete. Deleting one that items use says how many first; those items stay, with no area. All of it waits for Save.
 */
function Areas() {
  const { work, edit, data, saved } = useSettings();
  const confirm = useConfirm();
  const snack = useSnack();
  const list = work.areas.list;
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  const [addErr, setAddErr] = useState("");
  const [msg, setMsg] = useState("");
  const [bad, setBad] = useState<string | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const addInput = useRef<HTMLInputElement>(null);
  const ul = useRef<HTMLUListElement>(null);
  const drag = useRef<{ id: string; grab: number; y: number } | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);

  const uses = (id: string) => (saved.areas.list.some((a) => a.id === id) ? (data.areaUse[id] ?? 0) : 0);

  const rename = (id: string, value: string) => {
    setNames((n) => ({ ...n, [id]: value }));
    const v = normName(value);
    const clash = v && areaClash(list, v, id);
    if (!v) {
      setBad(id);
      return setMsg(`An area needs a name. Leave the field to keep “${list.find((a) => a.id === id)?.name}”.`);
    }
    if (clash) {
      setBad(id);
      return setMsg(`There’s already an area called “${clash.name}”.`);
    }
    setBad(null);
    setMsg("");
    edit((w) => {
      const a = w.areas.list.find((x) => x.id === id);
      if (a) a.name = v;
    });
  };

  const add = () => {
    const v = normName(draft);
    const clash = v && areaClash(list, v);
    const err = !v ? "Type a name for the new area first." : clash ? `“${clash.name}” is already an area. Pick another name.` : "";
    setAddErr(err);
    if (err) return addInput.current?.focus();
    edit((w) => void w.areas.list.push({ id: `new:${crypto.randomUUID()}`, name: v }));
    setDraft("");
    addInput.current?.focus();
  };

  const remove = async (a: AreaDraft) => {
    const n = uses(a.id);
    if (n) {
      const ok = await confirm({
        title: `Delete “${a.name}”?`,
        body: `${n === 1 ? "1 roadmap item is" : `${plural(n, "roadmap item")} are`} in ${a.name}. ${n === 1 ? "It stays" : "They stay"} on the roadmap, just without an area. Nothing changes for visitors until you save.`,
        confirmLabel: "Delete area",
        confirmIcon: "delete",
        tone: "amber",
      });
      if (!ok) return;
    }
    const before = work.areas.list;
    edit((w) => void (w.areas.list = w.areas.list.filter((x) => x.id !== a.id)));
    const what = n === 1 ? "Its item" : `Its ${n} items`;
    snack.show({
      message: `“${a.name}” deleted. ${n ? `${what} will have no area once you save.` : "Save to make it final."}`,
      action: {
        label: "Undo",
        onClick: () => {
          edit((w) => void (w.areas.list = before));
          snack.show({ message: `“${a.name}” is back.` });
        },
      },
    });
  };

  // Drag to reorder: the row follows the pointer and swaps with a neighbour as it passes the neighbour's middle.
  const place = () => {
    const d = drag.current;
    const li = d && ul.current?.querySelector<HTMLLIElement>(`[data-ar="${CSS.escape(d.id)}"]`);
    if (!d || !li) return;
    li.style.transform = "";
    const top = li.getBoundingClientRect().top;
    li.style.transform = `translateY(${d.y - d.grab - top}px)`;
  };
  useLayoutEffect(place);
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const d = drag.current;
      if (!d || !ul.current) return;
      d.y = e.clientY;
      const rows = [...ul.current.querySelectorAll<HTMLLIElement>("[data-ar]")];
      const others = rows.filter((r) => r.dataset.ar !== d.id);
      let at = others.length;
      for (let i = 0; i < others.length; i++) {
        const r = others[i].getBoundingClientRect();
        if (e.clientY < r.top + r.height / 2) {
          at = i;
          break;
        }
      }
      const cur = rows.findIndex((r) => r.dataset.ar === d.id);
      if (at !== cur) {
        edit((w) => {
          const k = w.areas.list.findIndex((x) => x.id === d.id);
          const [x] = w.areas.list.splice(k, 1);
          w.areas.list.splice(at, 0, x);
        });
      }
      place();
    };
    const end = () => {
      const d = drag.current;
      if (!d) return;
      const li = ul.current?.querySelector<HTMLLIElement>(`[data-ar="${CSS.escape(d.id)}"]`);
      if (li) li.style.transform = "";
      drag.current = null;
      setDragging(null);
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", end);
    addEventListener("pointercancel", end);
    return () => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", end);
      removeEventListener("pointercancel", end);
    };
  }, [edit]);

  return (
    <Grp title="Areas" id="grp-areas" hid="h-areas" hint="Optional groups for roadmap items, like Invoices or Payments. You pick one when you edit an item." raw>
      <div className={s.arBox}>
        {list.length ? (
          <ul className={s.arList} ref={ul} aria-label="Areas, in the order visitors see them">
            {list.map((a, k) => {
              const n = uses(a.id);
              return (
                <li key={a.id} data-ar={a.id} className={cx(s.ar, dragging === a.id && s.drag)}>
                  <span
                    className={s.arGrip}
                    title="Drag to reorder"
                    aria-hidden="true"
                    onPointerDown={(e) => {
                      if (e.button !== 0 || e.currentTarget.closest("fieldset")?.disabled) return;
                      e.preventDefault();
                      const top = e.currentTarget.closest("li")!.getBoundingClientRect().top;
                      drag.current = { id: a.id, grab: e.clientY - top, y: e.clientY };
                      setDragging(a.id);
                    }}
                  >
                    <Icon name="drag_indicator" />
                  </span>
                  <input
                    className={cx(s.stName, s.arName)}
                    value={names[a.id] ?? a.name}
                    maxLength={24}
                    spellCheck={false}
                    autoComplete="off"
                    aria-label={`Name of the ${a.name} area`}
                    aria-invalid={bad === a.id || undefined}
                    aria-describedby="ar-msg"
                    onChange={(e) => rename(a.id, e.target.value)}
                    onBlur={() => {
                      setNames((all) => Object.fromEntries(Object.entries(all).filter(([id]) => id !== a.id)));
                      setBad(null);
                      setMsg("");
                    }}
                  />
                  {n > 0 && <span className={s.arN}>{plural(n, "item")}</span>}
                  <span className={s.arBtns}>
                    <button type="button" className={s.stBtn} aria-label={`Move ${a.name} up`} disabled={k === 0} onClick={() => edit((w) => void (w.areas.list = moveArea(w.areas.list, a.id, -1)))}>
                      <Icon name="arrow_upward" />
                    </button>
                    <button
                      type="button"
                      className={s.stBtn}
                      aria-label={`Move ${a.name} down`}
                      disabled={k === list.length - 1}
                      onClick={() => edit((w) => void (w.areas.list = moveArea(w.areas.list, a.id, 1)))}
                    >
                      <Icon name="arrow_downward" />
                    </button>
                    <button type="button" className={s.stBtn} aria-label={`Delete the ${a.name} area`} onClick={() => void remove(a)}>
                      <Icon name="delete" />
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <Row>
            <Note icon="info">No areas yet. Items simply have no area.</Note>
          </Row>
        )}
        <div className={cx(s.r, s.arAdd)}>
          {adding ? (
            <>
              <div className={s.arNew}>
                <Field
                  id="ar-new"
                  label="New area"
                  placeholder="e.g. Integrations"
                  maxLength={24}
                  autoComplete="off"
                  spellCheck={false}
                  autoFocus
                  ref={addInput}
                  value={draft}
                  error={addErr || null}
                  sup={false}
                  onChange={(e) => {
                    setDraft(e.target.value);
                    setAddErr("");
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      add();
                    } else if (e.key === "Escape") {
                      e.preventDefault();
                      setAdding(false);
                    }
                  }}
                />
                <Button variant="filled" onClick={add}>
                  <Icon name="add" />
                  Add
                </Button>
                <Button variant="text" onClick={() => setAdding(false)}>
                  Done
                </Button>
              </div>
              <div className={cx(s.sup, addErr && s.supErr)} aria-live="polite">
                {addErr || "Enter adds it. Esc finishes."}
              </div>
            </>
          ) : (
            <Button
              onClick={() => {
                setAdding(true);
                setDraft("");
                setAddErr("");
              }}
            >
              <Icon name="add" />
              Add area
            </Button>
          )}
        </div>
      </div>
      <p className={cx(s.sup, s.supErr, s.arMsg)} id="ar-msg" aria-live="polite">
        {msg}
      </p>
      <div className={s.tlist}>
        <Toggle id="ar-show" title="Show areas on the public page" sub="Visitors see an item’s area in its details." on={work.areas.show} onChange={() => edit((w) => void (w.areas.show = !w.areas.show))} />
      </div>
    </Grp>
  );
}
