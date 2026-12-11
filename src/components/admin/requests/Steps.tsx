"use client";

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import type { DeclineTemplate } from "@/db/schema";
import { SUGGEST_SCORE, type Matcher } from "@/lib/similar";
import { buttonClass, iconButtonClass } from "../../ui/Button";
import { Icon, type IconName } from "../../ui/Icon";
import { Segmented } from "../../ui/Segmented";
import { StatusGlyph } from "../../ui/StatusGlyph";
import { Switch } from "../../ui/Switch";
import { TextArea, TextField } from "../../ui/TextField";
import { plural } from "./bits";
import { STATUS_META, type ItemType, type TriageData, type TriageItem, type TriageRequest } from "./types";
import s from "./Triage.module.css";

export type FlowKind = "accept" | "merge" | "decline" | "edit";
type Ref = { kind: "request" | "item"; id: string };
export type Flow = { kind: FlowKind; rid: string; preset?: { target?: Ref } };

export type StepResult =
  | { kind: "accept"; rid: string; mode: "link"; itemId: string; reply: string; notify: boolean }
  | { kind: "accept"; rid: string; mode: "create"; title: string; type: ItemType; statusId: string; reply: string; notify: boolean }
  | { kind: "merge"; rid: string; target: Ref }
  | { kind: "decline"; rid: string; reason: string; template: string | null }
  | { kind: "edit"; rid: string; title: string; description: string; type: ItemType; reply: string };
export type CommitStep = (result: StepResult) => void;

const HEAD: Record<FlowKind, { badge: string; icon: IconName; tone: "green" | "violet" | "gray" | "cyan"; title: string }> = {
  accept: { badge: "Accept", icon: "check", tone: "green", title: "Accept this request" },
  merge: { badge: "Merge", icon: "call_merge", tone: "violet", title: "Merge into…" },
  decline: { badge: "Decline", icon: "close", tone: "gray", title: "Decline, kindly" },
  edit: { badge: "Edit", icon: "edit", tone: "cyan", title: "Edit and reply" },
};

type StepProps = {
  flow: Flow;
  r: TriageRequest;
  data: TriageData;
  byId: Map<string, TriageRequest>;
  m: Matcher;
  busy: boolean;
  templates: DeclineTemplate[];
  onTemplates: (list: DeclineTemplate[]) => void;
  onCancel: () => void;
  onCommit: CommitStep;
};

/** A decision's step, inline in the detail pane in place of the request's body and actions. */
export function Step(props: StepProps) {
  const { flow } = props;
  if (flow.kind === "accept") return <AcceptStep {...props} />;
  if (flow.kind === "merge") return <MergeStep {...props} />;
  if (flow.kind === "decline") return <DeclineStep {...props} />;
  return <EditStep {...props} />;
}

/** The frame every step shares: back, a badge, a heading, the body, and Cancel / commit at the bottom. */
function Frame({
  kind,
  children,
  commit,
  canCommit,
  busy,
  onCommit,
  onCancel,
}: {
  kind: FlowKind;
  children: ReactNode;
  commit: string;
  canCommit: boolean;
  busy: boolean;
  onCommit: () => void;
  onCancel: () => void;
}) {
  const h = HEAD[kind];
  const body = useRef<HTMLDivElement>(null);
  // Focus the first choice (or the one marked data-af) when the step opens.
  useEffect(() => {
    const el = body.current?.querySelector<HTMLElement>("[data-af]") ?? body.current?.querySelector<HTMLElement>("button, input, textarea");
    el?.focus({ preventScroll: true });
  }, []);
  return (
    <form
      className={s.step}
      aria-labelledby="step-title"
      onSubmit={(e) => {
        e.preventDefault();
        if (canCommit && !busy) onCommit();
      }}
    >
      <div className={s.stepH}>
        <div className={s.stepTop}>
          <button type="button" className={iconButtonClass()} aria-label="Back" onClick={onCancel}>
            <Icon name="arrow_back" />
          </button>
          <span className={s.typeBadge} data-tone={h.tone}>
            <Icon name={h.icon} />
            {h.badge}
          </span>
        </div>
        <h2 id="step-title">{h.title}</h2>
      </div>
      <div className={s.stepB} ref={body}>
        {children}
      </div>
      <div className={s.stepF}>
        <button type="button" className={buttonClass("text")} onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className={buttonClass("strong")} data-tone={h.tone} disabled={!canCommit || busy}>
          {commit}
        </button>
      </div>
    </form>
  );
}

function Search({ label, value, onChange, autoFocus }: { label: string; value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  return (
    <label className={s.stepSearch}>
      <span className="sr">{label}</span>
      <Icon name="search" />
      <input
        type="search"
        placeholder={label}
        value={value}
        autoComplete="off"
        data-af={autoFocus || undefined}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
      />
    </label>
  );
}

type Pick = { ref: Ref; title: string; votes: number; tone: string; icon: ReactNode; sub: string; suggested: boolean };

/** A grouped list of radio rows (roadmap items or requests), best matches first. */
function Picks({ label, picks, value, onPick, empty }: { label: string; picks: Pick[]; value: Ref | null; onPick: (r: Ref) => void; empty: string }) {
  if (!picks.length) return <p className={`${s.picks} ${s.picksEmpty}`}>{empty}</p>;
  return (
    <div className={s.picks} role="radiogroup" aria-label={label}>
      {picks.map((p) => {
        const on = !!value && value.kind === p.ref.kind && value.id === p.ref.id;
        return (
          <button
            key={`${p.ref.kind}:${p.ref.id}`}
            type="button"
            role="radio"
            aria-checked={on}
            className={`${s.pk} sl`}
            data-tone={p.tone}
            onClick={() => onPick(p.ref)}
          >
            <span className={s.ic}>{p.icon}</span>
            <span>
              <span className={s.pkT}>{p.title}</span>
              <span className={s.pkS}>
                {p.suggested && <span className={s.pkTag}>Suggested</span>}
                {p.sub}
              </span>
            </span>
            <span className={s.pkV}>
              <Icon name={on ? "check" : "shift"} />
              <span>{p.votes}</span>
              <span className="sr"> votes</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** Ranks candidates against the request; the duplicate it was flagged with goes first. */
function useRanked<T extends { title: string; description: string; id: string; votes: number }>(r: TriageRequest, list: T[], m: Matcher, q: string, first?: string) {
  const ranked = useMemo(
    () =>
      list
        .map((x, i) => ({ x, score: m.compare(r, x).score + (x.id === first ? 100 : 0), i }))
        .sort((a, b) => b.score - a.score || b.x.votes - a.x.votes || a.i - b.i),
    [r, list, m, first],
  );
  const needle = q.trim().toLowerCase();
  return needle ? ranked.filter(({ x }) => `${x.title} ${x.description}`.toLowerCase().includes(needle)) : ranked;
}

const itemPick = (data: TriageData, i: TriageItem, score: number, prefix = ""): Pick => {
  const st = data.statuses.find((x) => x.id === i.statusId);
  return {
    ref: { kind: "item", id: i.id },
    title: i.title,
    votes: i.votes,
    tone: st?.tone ?? "gray",
    icon: <StatusGlyph kind={st?.kind ?? "backlog"} size={16} />,
    sub: `${prefix}${st?.label ?? ""}${i.type === "bug" ? " · Bug" : ""}`,
    suggested: score >= SUGGEST_SCORE,
  };
};

/* ---------------- accept ---------------- */

function AcceptStep({ flow, r, data, m, busy, onCancel, onCommit }: StepProps) {
  const open = useMemo(() => data.items.filter((i) => !i.done), [data.items]);
  const dupItem = r.dup?.kind === "item" ? r.dup.id : undefined;
  const [q, setQ] = useState("");
  const ranked = useRanked(r, open, m, q, dupItem);
  const best = ranked[0];
  const choices = data.statuses.filter((x) => x.kind !== "done");
  const [mode, setMode] = useState<"link" | "create">(dupItem || (best && best.score >= SUGGEST_SCORE) ? "link" : "create");
  const [itemId, setItemId] = useState<string | null>(flow.preset?.target?.kind === "item" ? flow.preset.target.id : (dupItem ?? null));
  const [title, setTitle] = useState(r.title);
  const [type, setType] = useState<ItemType>(r.type);
  const [statusId, setStatusId] = useState((choices.find((x) => x.kind === "planned") ?? choices[0])?.id ?? "");
  const [notify, setNotify] = useState(true);
  const [reply, setReply] = useState("");
  const tellId = useId();

  const item = itemId ? data.items.find((i) => i.id === itemId) : undefined;
  const status = data.statuses.find((x) => x.id === statusId);
  const can = mode === "link" ? !!item : title.trim().length >= 3 && !!statusId;

  return (
    <Frame
      kind="accept"
      commit={mode === "link" ? "Accept and link" : "Accept and create"}
      canCommit={can}
      busy={busy}
      onCancel={onCancel}
      onCommit={() =>
        mode === "link"
          ? onCommit({ kind: "accept", rid: r.id, mode, itemId: itemId!, reply, notify })
          : onCommit({ kind: "accept", rid: r.id, mode, title, type, statusId, reply, notify })
      }
    >
      <Segmented
        label="How to accept"
        className={s.modeSeg}
        value={mode}
        onChange={setMode}
        options={[
          { value: "link", label: "Link to an item" },
          { value: "create", label: "Create a new item" },
        ]}
      />
      {mode === "link" ? (
        <div>
          <Search label="Search the roadmap" value={q} onChange={setQ} />
          <Picks
            label="Roadmap items"
            picks={ranked.map(({ x, score }) => itemPick(data, x, score))}
            value={itemId ? { kind: "item", id: itemId } : null}
            onPick={(p) => setItemId(p.id)}
            empty={q.trim() ? `Nothing on the roadmap matches “${q.trim()}”. Create a new item instead.` : "Nothing open on the roadmap yet. Create a new item instead."}
          />
        </div>
      ) : (
        <div className={s.stepB} style={{ padding: 0 }}>
          <TextField label="Roadmap item title" className={s.tf} maxLength={120} autoComplete="off" value={title} onChange={(e) => setTitle(e.target.value)} />
          <div>
            <div className={s.lbl}>Type</div>
            <Segmented
              label="Type"
              className={s.typeSeg}
              value={type}
              onChange={setType}
              options={[
                { value: "feature", label: "Feature" },
                { value: "bug", label: "Bug" },
              ]}
            />
          </div>
          <div>
            <div className={s.lbl}>Status</div>
            <div className={s.chips} role="radiogroup" aria-label="Status">
              {choices.map((x) => (
                <button key={x.id} type="button" role="radio" aria-checked={x.id === statusId} className={`${s.chip} sl`} data-tone={x.tone} onClick={() => setStatusId(x.id)}>
                  <StatusGlyph kind={x.kind} />
                  {x.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
      <div className={s.loop} data-tone="green">
        <span className={s.ic}>
          <Icon name="mail" fill />
        </span>
        <span>
          <b>
            <em>{plural(r.votes, "voter")}</em> will get an email when this ships.
          </b>
          <small>
            {mode === "link"
              ? item
                ? `“${item.title}” goes from ${item.votes} to up to ${item.votes + r.votes} votes.`
                : "Pick the roadmap item it belongs to."
              : `It starts in ${status?.label ?? "the roadmap"} with ${plural(r.votes, "vote")}.`}
          </small>
        </span>
        <div className={s.swRow}>
          <span id={tellId}>Also email them today: “It’s on the roadmap”</span>
          <Switch checked={notify} onChange={() => setNotify(!notify)} aria-labelledby={tellId} />
        </div>
      </div>
      <TextArea
        label="Reply on the public page (optional)"
        className={s.tf}
        rows={2}
        value={reply}
        placeholder="Thanks! We’re planning this for early next year."
        onChange={(e) => setReply(e.target.value)}
      />
    </Frame>
  );
}

/* ---------------- merge ---------------- */

function MergeStep({ flow, r, data, byId, m, busy, onCancel, onCommit }: StepProps) {
  const [q, setQ] = useState("");
  const pool = useMemo(
    () => [
      ...[...byId.values()].filter((x) => x.id !== r.id && (x.status === "new" || x.status === "review")).map((x) => ({ ...x, ref: { kind: "request", id: x.id } as Ref })),
      ...data.items.filter((i) => !i.done).map((i) => ({ ...i, ref: { kind: "item", id: i.id } as Ref })),
    ],
    [byId, data.items, r.id],
  );
  const preset = flow.preset?.target ?? r.dup ?? null;
  const ranked = useRanked(r, pool, m, q, preset?.id);
  const [target, setTarget] = useState<Ref | null>(preset);
  const t = target ? pool.find((x) => x.ref.kind === target.kind && x.id === target.id) : undefined;
  const others = r.votes - 1;

  return (
    <Frame kind="merge" commit="Merge" canCommit={!!t} busy={busy} onCancel={onCancel} onCommit={() => t && onCommit({ kind: "merge", rid: r.id, target: t.ref })}>
      <div>
        <Search label="Search requests and the roadmap" value={q} onChange={setQ} autoFocus />
        <Picks
          label="Merge into"
          picks={ranked.map(({ x, score }) =>
            x.ref.kind === "item"
              ? itemPick(data, x as TriageItem, score, "Roadmap · ")
              : {
                  ref: x.ref,
                  title: x.title,
                  votes: x.votes,
                  tone: STATUS_META[(x as TriageRequest).status].tone,
                  icon: <Icon name="chat_bubble" />,
                  sub: `Request · ${STATUS_META[(x as TriageRequest).status].label}`,
                  suggested: score >= SUGGEST_SCORE,
                },
          )}
          value={target}
          onPick={setTarget}
          empty={`Nothing matches “${q.trim()}”.`}
        />
      </div>
      <div className={s.loop} data-tone="violet">
        <span className={s.ic}>
          <Icon name="call_merge" />
        </span>
        {t ? (
          <span>
            <span className={s.combo}>
              <span className={s.cv}>{r.votes}</span>
              <span className={s.op}>+</span>
              <span className={s.cv}>{t.votes}</span>
              <span className={s.op}>=</span>
              <span key={`${t.ref.kind}${t.id}`} className={`${s.cv} ${s.cvBig}`}>
                {r.votes + t.votes}
              </span>
              <span>votes</span>
            </span>
            <small>
              {r.author}
              {others > 0 ? ` and ${plural(others, "other voter")}` : ""} move to “{t.title}”.{" "}
              {t.ref.kind === "item" ? "They hear from you when it ships." : "They get an email now, and hear from you again when it’s decided."} Anyone who voted for both keeps one vote.
            </small>
          </span>
        ) : (
          <span>
            <b>Pick where it belongs.</b>
            <small>Votes and voters move over, so nobody has to vote twice.</small>
          </span>
        )}
      </div>
    </Frame>
  );
}

/* ---------------- decline ---------------- */

function DeclineStep({ r, busy, templates, onTemplates, onCancel, onCommit }: StepProps) {
  const [list, setList] = useState(templates);
  const [dirty, setDirty] = useState(false);
  const [tpl, setTpl] = useState(templates.length ? 0 : -1);
  const [text, setText] = useState(templates[0]?.body ?? "");
  const [editing, setEditing] = useState(false);
  const others = r.votes - 1;
  const edit = (next: DeclineTemplate[]) => {
    setList(next);
    setDirty(true);
  };
  const save = () => {
    if (!dirty) return;
    onTemplates(list.filter((t) => t.name.trim()));
    setDirty(false);
  };

  return (
    <Frame
      kind="decline"
      commit="Decline and send"
      canCommit={text.trim().length > 0}
      busy={busy}
      onCancel={() => (save(), onCancel())}
      onCommit={() => {
        save();
        onCommit({ kind: "decline", rid: r.id, reason: text, template: list[tpl] && list[tpl].body === text ? list[tpl].name : null });
      }}
    >
      <div>
        <div className={s.lbl}>
          <span id="tpl-l">Reason</span>
          <button
            type="button"
            className={buttonClass("text")}
            onClick={() => {
              if (editing) save();
              setEditing(!editing);
            }}
          >
            <Icon name={editing ? "check" : "edit"} />
            {editing ? "Done editing" : "Edit templates"}
          </button>
        </div>
        {editing ? (
          <div className={s.tplEd}>
            {list.map((t, k) => (
              <div key={k} className={s.tplRow}>
                <TextField
                  label="Template name"
                  className={s.tf}
                  value={t.name}
                  maxLength={60}
                  placeholder="e.g. Not a fit right now"
                  autoFocus={k === 0}
                  onChange={(e) => edit(list.map((x, i) => (i === k ? { ...x, name: e.target.value } : x)))}
                />
                <button
                  type="button"
                  className={iconButtonClass()}
                  aria-label={`Delete template “${t.name}”`}
                  onClick={() => {
                    edit(list.filter((_, i) => i !== k));
                    setTpl(tpl === k ? -1 : tpl > k ? tpl - 1 : tpl);
                  }}
                >
                  <Icon name="delete" />
                </button>
                <TextArea
                  label="Message"
                  className={`${s.tf} ${s.tplBody}`}
                  rows={3}
                  value={t.body}
                  placeholder="What the author reads"
                  onChange={(e) => edit(list.map((x, i) => (i === k ? { ...x, body: e.target.value } : x)))}
                />
              </div>
            ))}
            <button type="button" className={buttonClass("tonal", "md", `${s.tplAdd} ${s.tone}`)} data-tone="gray" onClick={() => edit([...list, { name: "New template", body: "" }])}>
              <Icon name="add" />
              Add template
            </button>
          </div>
        ) : list.length ? (
          <div className={`${s.chips} ${s.tplChips}`} role="radiogroup" aria-labelledby="tpl-l">
            {list.map((t, k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={k === tpl}
                data-af={k === Math.max(0, tpl) || undefined}
                className={`${s.chip} sl`}
                onClick={() => {
                  setTpl(k);
                  setText(t.body);
                }}
              >
                <Icon name="check" className={s.ck} />
                {t.name}
              </button>
            ))}
          </div>
        ) : (
          <p className={s.hintS}>No templates yet. Write your reason below, or add a template.</p>
        )}
      </div>
      <TextArea label={`Message to ${r.author}`} className={s.tf} rows={4} value={text} placeholder="A short, kind reason" onChange={(e) => setText(e.target.value)} />
      <div className={s.loop} data-tone="gray">
        <span className={s.ic}>
          <Icon name="mail" fill />
        </span>
        <span>
          <b>{r.author} will get an email with your reason.</b>
          <small>It also shows under the request on the public page{others > 0 ? `, so the other ${plural(others, "voter")} see it too` : ""}.</small>
        </span>
      </div>
    </Frame>
  );
}

/* ---------------- edit and reply ---------------- */

function EditStep({ r, busy, onCancel, onCommit }: StepProps) {
  const [title, setTitle] = useState(r.title);
  const [description, setDescription] = useState(r.description);
  const [type, setType] = useState<ItemType>(r.type);
  const [reply, setReply] = useState(r.reply?.text ?? "");
  return (
    <Frame
      kind="edit"
      commit="Save"
      canCommit={title.trim().length >= 3}
      busy={busy}
      onCancel={onCancel}
      onCommit={() => onCommit({ kind: "edit", rid: r.id, title, description, type, reply })}
    >
      <TextField label="Title" className={s.tf} data-af maxLength={120} autoComplete="off" value={title} onChange={(e) => setTitle(e.target.value)} />
      <TextArea label="Description" className={s.tf} rows={3} value={description} placeholder="What they’re trying to do" onChange={(e) => setDescription(e.target.value)} />
      <div>
        <div className={s.lbl}>Type</div>
        <Segmented
          label="Type"
          className={s.typeSeg}
          value={type}
          onChange={setType}
          options={[
            { value: "feature", label: "Feature" },
            { value: "bug", label: "Bug" },
          ]}
        />
      </div>
      <TextArea label="Reply, shown under the request" className={s.tf} rows={2} value={reply} placeholder="Thanks! We’re looking into it." onChange={(e) => setReply(e.target.value)} />
      <p className={s.hintS}>
        {r.author} sees your edits. A new reply also emails the {plural(r.votes, "voter")}.
      </p>
    </Frame>
  );
}
