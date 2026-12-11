"use client";

import Link from "next/link";
import { useId, useRef, useState, type ReactNode } from "react";
import { createArea, removeNewArea } from "@/app/admin/roadmap/actions";
import { isoDay, relative, shortDate } from "@/lib/format";
import { KIND_SHAPE } from "@/lib/shapes";
import { Button, buttonClass, iconButtonClass } from "../../ui/Button";
import { TypeChip } from "../../ui/Chips";
import { Dialog } from "../../ui/Dialog";
import { Icon } from "../../ui/Icon";
import { Segmented } from "../../ui/Segmented";
import { Deco } from "../../ui/Shapes";
import { useSnackbar } from "../../ui/Snackbar";
import { StatusGlyph } from "../../ui/StatusGlyph";
import { TextField } from "../../ui/TextField";
import { Avatar } from "../Avatar";
import { StatusChip } from "../../ui/Chips";
import { LoopCard } from "./LoopCard";
import { mailKind, targetChoices, targetLabel, type ActivityLine, type AdminArea, type AdminItem, type AdminStatus, type RoadmapData, type Target, type TargetKind } from "./model";
import { plural } from "./parts";
import { RichText } from "./RichText";
import e from "./Editor.module.css";
import { useBoardId } from "@/components/admin/BoardPin";

export type Draft = {
  title: string;
  description: string;
  type: "feature" | "bug";
  statusId: string;
  areaId: string | null;
  target: Target;
  visibility: "public" | "team";
  shippedOn: string | null;
};

export const draftOf = (i: AdminItem): Draft => ({
  title: i.title,
  description: i.description,
  type: i.type,
  statusId: i.statusId,
  areaId: i.areaId,
  target: { kind: i.targetKind, value: i.targetValue },
  visibility: i.visibility,
  shippedOn: i.shippedOn,
});

const sig = (d: Draft, done: boolean) =>
  JSON.stringify([d.title.replace(/\s+/g, " ").trim(), d.description.trim(), d.type, d.statusId, d.areaId, d.target.kind, d.target.value, d.visibility, done ? d.shippedOn : null]);

/**
 * The item editor (prototype 32), in a wide dialog: title, description, status (with the close-the-loop card when
 * the move emails voters), type, visibility, target, area (with an inline "New area"), votes and the requests linked
 * to it, ship date and the changelog when it's shipped, archive / delete, and its history. Nothing saves until Save;
 * Escape or Cancel closes it, and the screen offers to bring unsaved edits back.
 */
export function ItemEditor({
  open,
  item,
  data,
  start,
  onClose,
  onClosed,
  onSave,
  onArchive,
  onDelete,
}: {
  open: boolean;
  item: AdminItem;
  data: RoadmapData;
  /** Unsaved edits to start from (Restore after closing). */
  start: Draft | null;
  onClose: (draft: Draft, dirty: boolean) => void;
  onClosed: () => void;
  onSave: (draft: Draft, notify: boolean) => void;
  onArchive: () => void;
  onDelete: () => void;
}) {
  const boardId = useBoardId();
  const snack = useSnackbar();
  const ids = useId();
  const [draft, setDraft] = useState<Draft>(() => start ?? draftOf(item));
  const [notify, setNotify] = useState(true);
  const [preview, setPreview] = useState(false);
  const [badTitle, setBadTitle] = useState(false);
  const [newAreas, setNewAreas] = useState<AdminArea[]>([]);
  const [added, setAdded] = useState<(AdminArea & { op: string; gone: boolean }) | null>(null);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const descId = `${ids}-desc`;

  const statusById = new Map(data.statuses.map((s) => [s.id, s]));
  const st = statusById.get(draft.statusId) ?? data.statuses[0];
  const from = statusById.get(item.statusId) ?? st;
  const done = st.kind === "done";
  const dirty = sig(draft, done) !== sig(draftOf(item), done);
  const mail = mailKind(from.kind, st.kind);
  const emails = !!mail && notify && item.votes > 0;
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  const save = () => {
    const title = draft.title.replace(/\s+/g, " ").trim();
    if (title.length < 2) {
      setBadTitle(true);
      titleRef.current?.focus();
      snack.show({ message: "Give it a title first." });
      return;
    }
    if (!dirty) return onClose(draft, false);
    onSave({ ...draft, title, shippedOn: done ? (draft.shippedOn ?? data.today) : null }, notify);
  };

  const pickStatus = (s: AdminStatus) => {
    if (s.id === draft.statusId) return;
    setPreview(false);
    set({ statusId: s.id, shippedOn: s.kind === "done" ? (from.kind === "done" && item.shippedOn ? item.shippedOn : data.today) : draft.shippedOn });
  };

  const choices = targetChoices(data.today, { kind: item.targetKind, value: item.targetValue });
  const pickKind = (k: TargetKind) => {
    if (k === draft.target.kind) return;
    const own = item.targetKind === k ? item.targetValue : null;
    set({ target: k === "month" ? { kind: k, value: own ?? choices.months[1] } : k === "quarter" ? { kind: k, value: own ?? choices.quarters[1] } : { kind: k, value: null } });
  };

  const areas = [...data.areas, ...newAreas.filter((a) => !data.areas.some((x) => x.id === a.id))];
  const linkedVotes = item.links.reduce((a, l) => a + l.votes, 0);
  const updated = relative(isoDay(new Date(item.updatedAt)), data.today);
  const post = item.posts.find((p) => p.status === "published") ?? item.posts[0];

  const hero = (
    <div className={e.hero} data-tone={st.tone} data-morph="">
      <Deco shape={KIND_SHAPE[st.kind]} className={e.heroDeco} />
      <div className={e.pills}>
        <StatusChip status={st} onFill />
        <TypeChip type={draft.type} pill />
        {draft.visibility === "team" && (
          <span className={e.pillTeam}>
            <Icon name="lock" fill />
            <span>Team only</span>
          </span>
        )}
        {st.hidden && (
          <span className={e.pillTeam}>
            <Icon name="visibility_off" />
            <span>Status hidden from public</span>
          </span>
        )}
      </div>
      <label className="sr" htmlFor={`${ids}-title`}>
        Title
      </label>
      <textarea
        ref={titleRef}
        id={`${ids}-title`}
        className={e.title}
        rows={1}
        maxLength={90}
        value={draft.title}
        aria-invalid={badTitle || undefined}
        onChange={(ev) => {
          set({ title: ev.target.value.replace(/\n/g, " ") });
          setBadTitle(false);
        }}
        onKeyDown={(ev) => {
          if (ev.key === "Enter" && !ev.metaKey && !ev.ctrlKey) {
            ev.preventDefault();
            ev.currentTarget.closest(`.${e.ed}`)?.querySelector<HTMLElement>(`.${e.rteEd}`)?.focus();
          }
        }}
      />
      <div className={e.hm}>
        <span>
          <Icon name="shift" />
          {plural(item.votes, "vote")}
        </span>
        <span>
          <Icon name="call_merge" />
          {plural(item.links.length, "linked request")}
        </span>
      </div>
    </div>
  );

  const secStatus = (
    <section className={`${e.sec} ${e.sStatus}`}>
      <h3 id={`${ids}-st`}>Status</h3>
      <div className={e.chips} role="radiogroup" aria-labelledby={`${ids}-st`}>
        {data.statuses.map((s) => (
          <button key={s.id} type="button" role="radio" className={`${e.chip} sl`} data-tone={s.tone} aria-checked={s.id === draft.statusId} onClick={() => pickStatus(s)}>
            <StatusGlyph kind={s.kind} className={e.glyph} />
            {s.label}
            {s.hidden && <span className="sr"> (hidden from public)</span>}
          </button>
        ))}
      </div>
      {mail && (
        <LoopCard
          item={item}
          to={st}
          title={draft.title.trim() || item.title}
          target={draft.target}
          notify={notify}
          onNotify={() => setNotify(!notify)}
          preview={preview}
          onPreview={() => setPreview(!preview)}
          inEditor
          data={data}
        />
      )}
      {done && (
        <div className={e.ship}>
          <TextField
            label="Ship date"
            type="date"
            className={e.date}
            value={draft.shippedOn ?? data.today}
            onChange={(ev) => set({ shippedOn: ev.target.value || data.today })}
          />
          {post ? (
            <Link className={`${e.clLink} sl`} data-tone={st.tone} href={`/admin/changelog/${post.id}`}>
              <span className={e.ic}>
                <Icon name="new_releases" />
              </span>
              <span>
                <span className={e.k}>
                  {post.status === "published" ? "In the changelog" : "In a changelog draft"}
                  {post.date ? ` · ${shortDate(post.date, true)}` : ""}
                </span>
                <span className={e.v}>{(post.version ? `${post.version} · ` : "") + post.title}</span>
              </span>
              <Icon name="chevron_right" />
            </Link>
          ) : (
            <Link className={`${e.clLink} sl`} data-tone={st.tone} href={`/admin/changelog/new?items=${item.id}`}>
              <span className={e.ic}>
                <Icon name="add" />
              </span>
              <span>
                <span className={e.k}>Not in a changelog post yet</span>
                <span className={e.v}>Add to a changelog post</span>
              </span>
              <Icon name="chevron_right" />
            </Link>
          )}
        </div>
      )}
    </section>
  );

  const secDesc = (
    <section className={`${e.sec} ${e.sDesc}`}>
      <h3 id={descId}>Description</h3>
      <RichText value={draft.description} onChange={(md) => set({ description: md })} labelledBy={descId} placeholder="What it does and why it matters, in a sentence or two" />
    </section>
  );

  const secMeta = (
    <section className={`${e.sec} ${e.sMeta}`}>
      <h3>Details</h3>
      <div className={e.f}>
        <div className={e.lbl} id={`${ids}-type`}>
          Type
        </div>
        <Connected label="Type" value={draft.type} options={[["feature", "Feature"], ["bug", "Bug"]]} onChange={(type) => set({ type })} />
      </div>
      <div className={e.f}>
        <div className={e.lbl}>Visibility</div>
        <Connected label="Visibility" value={draft.visibility} options={[["public", "Public"], ["team", "Team only"]]} onChange={(visibility) => set({ visibility })} />
        <p className={e.hint} style={{ marginTop: 8 }}>
          {draft.visibility === "team" ? "Only your team sees it. It’s left off the public page." : "Everyone sees it on the public page."}
        </p>
      </div>
      <div className={e.f}>
        <div className={e.lbl}>Target</div>
        <Segmented<TargetKind>
          label="Target"
          className={e.seg}
          value={draft.target.kind}
          onChange={pickKind}
          options={[
            { value: "none", label: "None" },
            { value: "soon", label: "Soon" },
            { value: "month", label: "Month" },
            { value: "quarter", label: "Quarter" },
          ]}
        />
        <div className={e.tv}>
          {draft.target.kind === "soon" && <p className={e.hint}>Shows as “Soon” on the public page. No date promised.</p>}
          {(draft.target.kind === "month" || draft.target.kind === "quarter") && (
            <div className={`${e.chips} ${e.secChips}`} role="radiogroup" aria-label={draft.target.kind === "month" ? "Month" : "Quarter"}>
              {(draft.target.kind === "month" ? choices.months : choices.quarters).map((v) => (
                <ChipRadio key={v} checked={draft.target.value === v} onClick={() => set({ target: { kind: draft.target.kind, value: v } })}>
                  {targetLabel({ kind: draft.target.kind, value: v })}
                </ChipRadio>
              ))}
            </div>
          )}
        </div>
      </div>
      <div className={e.f}>
        <div className={e.lbl}>
          <span id={`${ids}-area`}>Area</span>
          <Link className={`${e.lblLink} sl`} href="/admin/settings#areas">
            Manage areas
          </Link>
        </div>
        <AreaPicker
          areas={areas}
          value={draft.areaId}
          labelledBy={`${ids}-area`}
          onPick={(areaId) => set({ areaId })}
          onCreate={async (name) => {
            const r = await createArea(boardId, { name, itemId: item.id });
            if (!r.ok) return r.error;
            setNewAreas((a) => [...a, r.area]);
            set({ areaId: r.area.id });
            setAdded({ ...r.area, op: r.op, gone: false });
            return null;
          }}
        />
        {added && (
          // In the dialog, not the snackbar: the page behind a modal dialog can't be clicked.
          <p className={`${e.hint} ${e.areaMsg}`} role="status">
            {added.gone ? (
              `Removed the area “${added.name}”.`
            ) : (
              <>
                Added the area “{added.name}”. You can rename or remove areas in Settings.{" "}
                <button
                  type="button"
                  className={e.inlineUndo}
                  onClick={async () => {
                    setNewAreas((a) => a.filter((x) => x.id !== added.id));
                    setDraft((d) => (d.areaId === added.id ? { ...d, areaId: null } : d));
                    setAdded({ ...added, gone: true });
                    const u = await removeNewArea(boardId, { id: added.id, itemId: item.id, op: added.op });
                    if (!u.ok) snack.show({ message: u.error });
                  }}
                >
                  Undo
                </button>
              </>
            )}
          </p>
        )}
      </div>
    </section>
  );

  const secVotes = (
    <section className={`${e.sec} ${e.sVotes}`}>
      <h3>
        Votes <small>Read-only</small>
      </h3>
      <div className={e.vsum} data-tone={st.tone}>
        <span className={e.vc} aria-hidden="true">
          <Icon name="shift" />
          <b>{item.votes}</b>
        </span>
        <span>
          <b className={e.big}>{item.votes ? plural(item.votes, "vote") : "No votes yet"}</b>
          <small>
            {item.links.length
              ? `${plural(item.links.length, "linked request")}${item.direct ? ` · ${item.direct} voted on the item directly` : ""}`
              : item.votes
                ? "All voted on the item directly"
                : "Votes come from visitors and linked requests"}
          </small>
        </span>
      </div>
      <ul className={e.lreq}>
        {item.links.length ? (
          item.links.map((l) => (
            <li key={l.id}>
              <Link className={`${e.lr} sl`} href={`/admin/requests?request=${l.id}`} title="Open in Requests">
                <span className={e.lrV}>
                  <Icon name="shift" />
                  {l.votes}
                  <span className="sr"> votes</span>
                </span>
                <span>
                  <span className={e.lrT}>{l.title}</span>
                  <span className={e.lrS}>
                    {l.author ?? "Someone"} · {l.status === "merged" ? "merged request" : l.status === "accepted" ? "accepted request" : "linked request"}
                  </span>
                </span>
                <Icon name="open_in_new" />
              </Link>
            </li>
          ))
        ) : (
          <li>
            <div className={e.lrX}>
              <span className={e.lrV}>
                <Icon name="call_merge" />
              </span>
              <span className={e.lrT}>No linked requests yet. Requests you accept or merge into this item show up here.</span>
            </div>
          </li>
        )}
      </ul>
      {linkedVotes > 0 && <span className="sr">{linkedVotes} votes on linked requests</span>}
    </section>
  );

  const secAct = (
    <section className={`${e.sec} ${e.sAct}`}>
      <h3>Activity</h3>
      {item.activity.length ? (
        <ol className={e.act}>
          {item.activity.map((a) => (
            <li key={a.id}>
              <Avatar name={a.actor ?? "Someone"} image={a.actorImage} size={24} />
              <span>
                {historyText(a, statusById, data.areas)}
                {a.agent ? ` via API key ‘${a.actor ?? "deleted"}’` : a.actor ? ` by ${a.actor.split(/\s+/)[0]}` : ""}
                <small>
                  {" "}
                  · {ago(a.at, data.today)}
                  {historyExtra(a)}
                </small>
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p className={e.hint}>Nothing yet.</p>
      )}
    </section>
  );

  const secDanger = (
    <section className={`${e.sec} ${e.sDanger}`}>
      <div className={e.dz}>
        <button type="button" className={buttonClass("soft", "sm")} data-tone="gray" onClick={onArchive}>
          <Icon name="archive" />
          Archive
        </button>
        <button type="button" className={buttonClass("text", "sm")} style={{ color: "var(--err)" }} onClick={onDelete}>
          <Icon name="delete" />
          Delete
        </button>
        <p className={e.hint}>Archiving takes it off the roadmap. You can bring it back any time.</p>
      </div>
    </section>
  );

  return (
    <Dialog open={open} onClose={() => onClose(draft, dirty)} onClosed={onClosed} labelledBy={`${ids}-h`} className={e.wide}>
      <div
        className={e.ed}
        onKeyDown={(ev) => {
          if (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey)) {
            ev.preventDefault();
            save();
          }
        }}
      >
        <div className={e.bar}>
          <h2 id={`${ids}-h`}>
            Edit item<small>Updated {updated}</small>
          </h2>
          <button type="button" className={iconButtonClass()} aria-label="Close the editor" onClick={() => onClose(draft, dirty)}>
            <Icon name="close" />
          </button>
        </div>
        {hero}
        <div className={e.cols}>
          <div className={e.main}>
            {secDesc}
            {secVotes}
            {secAct}
          </div>
          <div className={e.side}>
            {secStatus}
            {secMeta}
            {secDanger}
          </div>
        </div>
        <div className={e.foot}>
          <span className={e.dirty} aria-live="polite">
            {dirty && (
              <>
                <i aria-hidden="true" />
                Unsaved changes
              </>
            )}
          </span>
          <Button variant="text" onClick={() => onClose(draft, dirty)}>
            Cancel
          </Button>
          <Button variant="filled" disabled={!dirty} onClick={save}>
            {emails ? `Save and email ${item.votes}` : "Save"}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

/** Two connected buttons with one pressed (M3 connected button group). */
function Connected<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className={e.conn} role="group" aria-label={label}>
      {options.map(([v, l]) => (
        <button key={v} type="button" className="sl" aria-pressed={v === value} onClick={() => onChange(v)}>
          {l}
        </button>
      ))}
    </div>
  );
}

function ChipRadio({ checked, onClick, children }: { checked: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" role="radio" className={`${e.chip} ${e.plain} sl`} aria-checked={checked} onClick={onClick}>
      <Icon name="check" className={e.ck} />
      {children}
    </button>
  );
}

/** Area chips, and "New area": an inline field (Enter adds and picks it, Escape cancels). */
function AreaPicker({
  areas,
  value,
  labelledBy,
  onPick,
  onCreate,
}: {
  areas: AdminArea[];
  value: string | null;
  labelledBy: string;
  onPick: (id: string | null) => void;
  onCreate: (name: string) => Promise<string | null>;
}) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const msgId = useId();
  const input = useRef<HTMLInputElement>(null);
  const newBtn = useRef<HTMLButtonElement>(null);

  const cancel = () => {
    setAdding(false);
    setName("");
    setError(null);
    requestAnimationFrame(() => newBtn.current?.focus({ preventScroll: true }));
  };
  const submit = async () => {
    const clean = name.replace(/\s+/g, " ").trim();
    if (!clean) return fail("Type a name for the area first.");
    const dup = areas.find((a) => a.name.replace(/\s+/g, " ").trim().toLowerCase() === clean.toLowerCase());
    if (dup) return fail(`There’s already an area called “${dup.name}”. Pick it from the list.`);
    setBusy(true);
    const err = await onCreate(clean);
    setBusy(false);
    if (err) return fail(err);
    setAdding(false);
    setName("");
    setError(null);
  };
  const fail = (msg: string) => {
    setError(msg);
    input.current?.focus({ preventScroll: true });
  };

  return (
    <>
      <div className={`${e.chips} ${e.secChips}`}>
        <div role="radiogroup" aria-labelledby={labelledBy} style={{ display: "contents" }}>
          {[{ id: "", name: "None" }, ...areas].map((a) => (
            <ChipRadio key={a.id || "none"} checked={(value ?? "") === a.id} onClick={() => onPick(a.id || null)}>
              {a.name}
            </ChipRadio>
          ))}
        </div>
        {adding ? (
          <form
            className={e.areaNew}
            autoComplete="off"
            noValidate
            onSubmit={(ev) => {
              ev.preventDefault();
              void submit();
            }}
          >
            <label className="sr" htmlFor={`${msgId}-in`}>
              New area name
            </label>
            <input
              ref={input}
              id={`${msgId}-in`}
              autoFocus
              maxLength={32}
              placeholder="Name the area"
              enterKeyHint="done"
              aria-describedby={msgId}
              aria-invalid={!!error || undefined}
              value={name}
              onChange={(ev) => {
                setName(ev.target.value);
                setError(null);
              }}
              onKeyDown={(ev) => {
                if (ev.key === "Escape") {
                  ev.preventDefault();
                  ev.stopPropagation();
                  cancel();
                }
              }}
            />
            <Button type="submit" variant="filled" size="sm" disabled={busy}>
              Add
            </Button>
            <button type="button" className={iconButtonClass()} aria-label="Cancel the new area" onClick={cancel}>
              <Icon name="close" />
            </button>
          </form>
        ) : (
          <button ref={newBtn} type="button" className={`${e.chip} ${e.newChip} sl`} onClick={() => setAdding(true)}>
            <Icon name="add" />
            New area
          </button>
        )}
      </div>
      {adding && (
        <p className={`${e.hint} ${e.areaMsg} ${error ? e.err : ""}`} id={msgId} role={error ? "alert" : undefined}>
          {error ?? "Press Enter to add it, Esc to cancel."}
        </p>
      )}
    </>
  );
}

/* ---------- history lines ---------- */

const str = (v: unknown) => (typeof v === "string" ? v : null);

function historyText(a: ActivityLine, statuses: Map<string, AdminStatus>, areas: AdminArea[]): ReactNode {
  const d = a.data;
  switch (a.kind) {
    case "created":
      return "Created";
    case "moved":
      return (
        <>
          Moved to <b>{statuses.get(str(d.to) ?? "")?.label ?? str(d.toLabel) ?? "another status"}</b>
        </>
      );
    case "reordered":
      return (
        <>
          Moved it {Number(d.to) < Number(d.from) ? "up" : "down"} in <b>{statuses.get(str(d.status) ?? "")?.label ?? str(d.statusLabel)}</b>
        </>
      );
    case "target":
      return str(d.label) ? (
        <>
          Set the target to <b>{str(d.label)}</b>
        </>
      ) : (
        "Removed the target"
      );
    case "renamed":
      return `Renamed it “${str(d.to)}”`;
    case "described":
      return "Edited the description";
    case "type":
      return (
        <>
          Marked it as a <b>{d.to === "bug" ? "bug" : "feature"}</b>
        </>
      );
    case "area": {
      const name = areas.find((x) => x.id === d.to)?.name ?? str(d.label);
      return name ? (
        <>
          Put it in <b>{name}</b>
        </>
      ) : (
        "Cleared the area"
      );
    }
    case "area.created":
      return (
        <>
          Added the area <b>{str(d.name)}</b>
        </>
      );
    case "visibility":
      return (
        <>
          Made it <b>{d.to === "team" ? "team-only" : "public"}</b>
        </>
      );
    case "shipdate":
      return str(d.to) ? (
        <>
          Set the ship date to <b>{shortDate(str(d.to)!, true)}</b>
        </>
      ) : (
        "Cleared the ship date"
      );
    case "archived":
      return "Archived it";
    case "restored":
      return "Restored it";
  }
  // Lines other screens write (a request accepted or merged into this item, a changelog post…).
  const title = str(d.requestTitle) ?? str(d.title);
  const verb = a.kind.replace(/[._-]+/g, " ").replace(/^\w/, (c) => c.toUpperCase());
  return title ? `${verb} “${title}”` : verb;
}

function historyExtra(a: ActivityLine) {
  if (a.kind !== "moved" || typeof a.data.voters !== "number") return "";
  const n = a.data.voters;
  return a.data.notify ? ` · email to ${plural(n, "voter")}` : " · no emails sent";
}

/** "today", "yesterday", "3d ago", "2w ago", "4mo ago": days count in UTC, like the rest of the admin. */
function ago(at: string, today: string) {
  const n = Math.round((Date.parse(today) - Date.parse(at.slice(0, 10))) / 864e5);
  if (n <= 0) return "today";
  if (n === 1) return "yesterday";
  if (n < 7) return `${n}d ago`;
  if (n < 31) return `${Math.floor(n / 7)}w ago`;
  return `${Math.max(1, Math.round(n / 30.4))}mo ago`;
}

