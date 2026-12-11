"use client";

import { useMemo, useOptimistic, useRef, useState, useTransition } from "react";
import {
  archiveItem,
  deleteItem,
  discardItem,
  moveItem,
  quickAdd as quickAddAction,
  restoreItem,
  saveItem,
  unarchiveItem,
  undeleteItem,
  type ItemState,
} from "@/app/admin/roadmap/actions";
import type { ActionResult } from "@/lib/server/admin";
import { AdminPage } from "../AdminPage";
import { EmptyState } from "../States";
import { buttonClass, iconButtonClass } from "../../ui/Button";
import { useConfirm } from "../../ui/ConfirmDialog";
import { Icon, type IconName } from "../../ui/Icon";
import { PieceLayers, Segmented, segmentedStyles as seg } from "../../ui/Segmented";
import { useSnackbar } from "../../ui/Snackbar";
import { StatusGlyph } from "../../ui/StatusGlyph";
import { RoadmapContext, type MoveOptions, type RoadmapApi } from "./context";
import { ItemEditor, type Draft } from "./ItemEditor";
import { LoopDialog } from "./LoopDialog";
import { mailKind, mdToPlain, placeAt, sameTarget, targetForColumn, targetLabel, timelineColumn, type AdminItem, type RoadmapData, type Target } from "./model";
import { plural, QuickAdd } from "./parts";
import { useDrag, type DropAt } from "./useDrag";
import { useRoadmapView, type RoadmapViewName } from "./useView";
import { Archived, BlocksView, ListView, TimelineView } from "./Views";
import s from "./Roadmap.module.css";
import { useBoardId } from "@/components/admin/BoardPin";

/* ---------- optimistic changes: the screen shows a change at once; the server's answer replaces it ---------- */

type Op =
  | { t: "patch"; id: string; fields: Partial<AdminItem> }
  | { t: "place"; id: string; statusId: string; index: number }
  | { t: "add"; item: AdminItem }
  | { t: "remove"; id: string };

function reduce(items: AdminItem[], op: Op): AdminItem[] {
  switch (op.t) {
    case "patch":
      return items.map((i) => (i.id === op.id ? { ...i, ...op.fields } : i));
    case "add":
      return [...items.filter((i) => i.id !== op.item.id), op.item];
    case "remove":
      return items.filter((i) => i.id !== op.id);
    case "place": {
      const col = items
        .filter((i) => i.statusId === op.statusId && !i.archived && i.id !== op.id)
        .sort((a, b) => a.position - b.position)
        .map((i) => i.id);
      const order = placeAt(col, op.id, op.index);
      const pos = new Map(order.map((id, k) => [id, k]));
      return items.map((i) => (pos.has(i.id) ? { ...i, statusId: i.id === op.id ? op.statusId : i.statusId, position: pos.get(i.id)! } : i));
    }
  }
}

/** Keys for dialogs and temporary ids: a counter, so they never collide. */
let seq = 0;
const nextKey = () => ++seq;

const own = (i: AdminItem): Target => ({ kind: i.targetKind, value: i.targetValue });

/** The optimistic ops that put an item back to a state from before a change. */
function opsFor(id: string, st: ItemState): Op[] {
  const fields: Partial<AdminItem> = {};
  if (st.title !== undefined) fields.title = st.title;
  if (st.description !== undefined) fields.description = st.description;
  if (st.type !== undefined) fields.type = st.type;
  if (st.areaId !== undefined) fields.areaId = st.areaId;
  if (st.target !== undefined) Object.assign(fields, { targetKind: st.target.kind, targetValue: st.target.value });
  if (st.visibility !== undefined) fields.visibility = st.visibility;
  if (st.shippedOn !== undefined) fields.shippedOn = st.shippedOn;
  return [{ t: "place", id, statusId: st.statusId, index: st.index }, { t: "patch", id, fields }];
}

const VIEWS: { value: RoadmapViewName; label: string; icon: IconName }[] = [
  { value: "blocks", label: "Blocks", icon: "view_column" },
  { value: "list", label: "List", icon: "view_agenda" },
  { value: "timeline", label: "Timeline", icon: "view_timeline" },
];

/**
 * The admin roadmap (prototype 32): quick add, moving items (drag and drop, or the status menu), Blocks / List /
 * Timeline, the Features / Bugs filter and search, the item editor, archive and delete. Every change shows at once,
 * runs a server action, and offers Undo in the snackbar.
 */
export function RoadmapScreen({ data }: { data: RoadmapData }) {
  const boardId = useBoardId();
  const snack = useSnackbar();
  const confirm = useConfirm();
  const [items, apply] = useOptimistic(data.items, reduce);
  const [, startTransition] = useTransition();
  const [view, setView] = useRoadmapView();
  const [type, setType] = useState<"all" | "feature" | "bug">("all");
  const [q, setQ] = useState("");
  const [editor, setEditor] = useState<{ id: string; start: Draft | null; open: boolean; key: number } | null>(null);
  const [loop, setLoop] = useState<{ id: string; statusId: string; opts: MoveOptions; open: boolean; key: number } | null>(null);
  const [arrived, setArrived] = useState<string | null>(null);
  const [zeroSt, setZeroSt] = useState<string | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const statusById = useMemo(() => new Map(data.statuses.map((x) => [x.id, x])), [data.statuses]);
  const areaById = useMemo(() => new Map(data.areas.map((a) => [a.id, a])), [data.areas]);
  const active = items.filter((i) => !i.archived);
  const archived = items.filter((i) => i.archived);
  const column = (statusId: string) => active.filter((i) => i.statusId === statusId).sort((a, b) => a.position - b.position);
  const indexIn = (i: AdminItem) => column(i.statusId).findIndex((x) => x.id === i.id);
  const find = (id: string) => items.find((i) => i.id === id);

  const query = q.trim().toLowerCase();
  const matches = (i: AdminItem) =>
    (type === "all" || i.type === type) &&
    (!query || `${i.title} ${mdToPlain(i.description)} ${i.areaId ? (areaById.get(i.areaId)?.name ?? "") : ""}`.toLowerCase().includes(query));
  const shown = active.filter(matches).sort((a, b) => a.position - b.position);
  const filtered = !!query || type !== "all";

  /** Runs one change: the optimistic ops now, the action, then `done` with its result (or the error in the snackbar). */
  function run<R extends object>(ops: Op[], call: () => Promise<ActionResult<R>>, done: (r: R) => void) {
    startTransition(async () => {
      ops.forEach((op) => apply(op));
      const r = await call();
      if (!r.ok) snack.show({ message: r.error });
      else done(r);
    });
  }

  const arrive = (id: string) => {
    setArrived(id);
    setTimeout(() => setArrived((a) => (a === id ? null : a)), 700);
  };

  const undoTo = (id: string, before: ItemState, op: string, sent: boolean) =>
    run(opsFor(id, before), () => restoreItem(boardId, { id, state: before, op }), () => {
      arrive(id);
      snack.show({ message: sent ? "Undone. The email to voters was cancelled." : "Undone." });
    });

  /* ---------- moving ---------- */

  function doMove(item: AdminItem, statusId: string, opts: MoveOptions, notify: boolean, shippedOn: string | null) {
    const to = statusById.get(statusId)!;
    const moved = statusId !== item.statusId;
    const target = opts.target && !sameTarget(opts.target, own(item)) ? opts.target : undefined;
    const index = opts.index ?? (moved ? 0 : Math.max(0, indexIn(item)));
    const ship = to.kind === "done" ? (shippedOn ?? item.shippedOn ?? data.today) : null;
    const fields: Partial<AdminItem> = { shippedOn: ship, updatedAt: new Date().toISOString() };
    if (target) Object.assign(fields, { targetKind: target.kind, targetValue: target.value });
    const title = item.title;
    run(
      [
        { t: "place", id: item.id, statusId, index },
        { t: "patch", id: item.id, fields },
      ],
      () => moveItem(boardId, { id: item.id, statusId, index: opts.index ?? null, target, shippedOn: ship, notify }),
      (r) => {
        if (!r.op) return;
        arrive(item.id);
        const tl = target ? targetLabel(target) || "none" : null;
        let message: string;
        if (moved) {
          message = to.kind === "done" ? `Shipped “${title}”.` : `Moved “${title}” to ${to.label}.`;
          if (tl) message += ` Target: ${tl}.`;
          if (r.mail && r.voters) message += r.sent ? ` ${plural(r.voters, "voter")} get${r.voters === 1 ? "s" : ""} an email.` : " No emails this time.";
        } else if (target) {
          message = target.kind === "none" ? `“${title}” is unscheduled now.` : `“${title}” now targets ${tl}.`;
        } else {
          message = `Moved “${title}” ${index < r.before.index ? "up" : "down"} in ${to.label}.`;
        }
        snack.show({ message, action: { label: "Undo", onClick: () => undoTo(item.id, r.before, r.op, r.sent) } });
      },
    );
  }

  const move: RoadmapApi["move"] = (item, statusId, opts = {}) => {
    const from = statusById.get(item.statusId);
    const to = statusById.get(statusId);
    if (!from || !to) return;
    if (statusId === item.statusId) {
      const tChange = opts.target && !sameTarget(opts.target, own(item));
      if (!tChange && (opts.index == null || opts.index === indexIn(item))) return;
      return doMove(item, statusId, opts, true, null);
    }
    if (mailKind(from.kind, to.kind)) return setLoop({ id: item.id, statusId, opts, open: true, key: nextKey() });
    doMove(item, statusId, opts, true, null);
  };

  const nudge: RoadmapApi["nudge"] = (item, delta) => {
    const k = indexIn(item);
    if (k < 0) return;
    doMove(item, item.statusId, { index: Math.max(0, k + delta) }, true, null);
  };

  /* ---------- quick add ---------- */

  const quickAdd: RoadmapApi["quickAdd"] = (statusId, raw) => {
    let title = raw.replace(/\s+/g, " ").trim();
    if (title.length < 2) {
      snack.show({ message: "Type a title, then press Enter." });
      return false;
    }
    let kind: "feature" | "bug" = "feature";
    const m = /^(bug|fix)\s*:\s*/i.exec(title);
    if (m && title.length > m[0].length + 1) {
      kind = "bug";
      title = title.slice(m[0].length);
    }
    title = title.charAt(0).toUpperCase() + title.slice(1);
    const st = statusById.get(statusId)!;
    const temp: AdminItem = {
      id: `new-${nextKey()}`,
      type: kind,
      statusId,
      areaId: null,
      title,
      description: "",
      targetKind: "none",
      targetValue: null,
      visibility: "public",
      position: column(statusId).length,
      shippedOn: st.kind === "done" ? data.today : null,
      archived: false,
      updatedAt: new Date().toISOString(),
      votes: 0,
      direct: 0,
      voters: [],
      links: [],
      posts: [],
      activity: [],
    };
    const visible = matches(temp);
    run([{ t: "add", item: temp }], () => quickAddAction(boardId, { title, statusId, type: kind }), (r) => {
      arrive(r.id);
      snack.show({
        message: `Added ${kind === "bug" ? "bug " : ""}“${title}” to ${st.label}.${visible ? "" : " Clear the search or filter to see it."}`,
        action: { label: "Undo", onClick: () => run([{ t: "remove", id: r.id }], () => discardItem(boardId, { id: r.id }), () => snack.show({ message: "Undone." })) },
      });
    });
    return true;
  };

  /* ---------- archive, restore, delete ---------- */

  const closeEditorFor = (id: string) => setEditor((e) => (e && e.id === id ? { ...e, open: false } : e));

  const archive: RoadmapApi["archive"] = (item) => {
    closeEditorFor(item.id);
    run([{ t: "patch", id: item.id, fields: { archived: true } }], () => archiveItem(boardId, { id: item.id }), (r) =>
      snack.show({
        message: `Archived “${item.title}”. It’s off the roadmap.`,
        action: {
          label: "Undo",
          onClick: () =>
            run(
              [
                { t: "patch", id: item.id, fields: { archived: false } },
                { t: "place", id: item.id, statusId: item.statusId, index: r.index },
              ],
              () => unarchiveItem(boardId, { id: item.id, index: r.index, undo: r.op }),
              () => {
                arrive(item.id);
                snack.show({ message: "Undone." });
              },
            ),
        },
      }),
    );
  };

  const restore: RoadmapApi["restore"] = (item) => {
    run(
      [
        { t: "patch", id: item.id, fields: { archived: false } },
        { t: "place", id: item.id, statusId: item.statusId, index: 0 },
      ],
      () => unarchiveItem(boardId, { id: item.id }),
      (r) => {
        arrive(item.id);
        snack.show({
          message: `Restored “${item.title}” to ${statusById.get(item.statusId)?.label}.`,
          action: {
            label: "Undo",
            onClick: () => run([{ t: "patch", id: item.id, fields: { archived: true } }], () => archiveItem(boardId, { id: item.id, undo: r.op }), () => snack.show({ message: "Undone." })),
          },
        });
      },
    );
  };

  const remove: RoadmapApi["remove"] = (item) => {
    void (async () => {
      const ok = await confirm({
        title: `Delete “${item.title}”?`,
        body:
          item.votes > 0
            ? `It leaves the roadmap with its history and the ${plural(item.direct, "vote")} cast on it. Linked requests keep theirs. Archive it instead if you might want it back.`
            : "It leaves the roadmap with its history. Archive it instead if you might want it back.",
        confirmLabel: "Delete",
        confirmIcon: "delete",
        destructive: true,
      });
      if (!ok) return;
      closeEditorFor(item.id);
      run([{ t: "remove", id: item.id }], () => deleteItem(boardId, { id: item.id }), (r) =>
        snack.show({
          message: `Deleted “${item.title}”.`,
          action: {
            label: "Undo",
            onClick: () =>
              run([{ t: "add", item }], () => undeleteItem(boardId, { snapshot: r.snapshot }), () => {
                arrive(item.id);
                snack.show({ message: `Restored “${item.title}”.` });
              }),
          },
        }),
      );
    })();
  };

  /* ---------- the editor ---------- */

  const edit = (id: string) => setEditor({ id, start: null, open: true, key: nextKey() });

  function saveDraft(item: AdminItem, d: Draft, notify: boolean) {
    setEditor((e) => (e ? { ...e, open: false } : e));
    const to = statusById.get(d.statusId)!;
    const moved = d.statusId !== item.statusId;
    const fields: Partial<AdminItem> = {
      title: d.title,
      description: d.description,
      type: d.type,
      areaId: d.areaId,
      targetKind: d.target.kind,
      targetValue: d.target.kind === "month" || d.target.kind === "quarter" ? d.target.value : null,
      visibility: d.visibility,
      shippedOn: d.shippedOn,
      updatedAt: new Date().toISOString(),
    };
    const ops: Op[] = [{ t: "patch", id: item.id, fields }];
    if (moved) ops.unshift({ t: "place", id: item.id, statusId: d.statusId, index: 0 });
    run(ops, () => saveItem(boardId, { id: item.id, ...d, notify }), (r) => {
      arrive(item.id);
      let message = moved ? `Saved. “${d.title}” is ${to.kind === "done" ? "shipped" : `in ${to.label} now`}.` : `Saved “${d.title}”.`;
      if (moved && r.mail && r.voters) message += r.sent ? ` ${plural(r.voters, "voter")} get${r.voters === 1 ? "s" : ""} an email.` : " No emails this time.";
      snack.show({ message, action: { label: "Undo", onClick: () => undoTo(item.id, r.before, r.op, r.sent) } });
      requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-edit="${item.id}"]`)?.focus({ preventScroll: true }));
    });
  }

  /* ---------- drag and drop ---------- */

  useDrag(stage, {
    enabled: active.length > 0,
    valid: (id, zone) => {
      const it = find(id);
      if (!it) return false;
      if (zone === "tray") return statusById.get(it.statusId)?.kind !== "done" && !!targetLabel(own(it));
      const [kind, rest] = [zone.slice(0, 1), zone.slice(2)];
      const [statusId, col] = rest.split("|");
      if (kind === "s") return statusId !== it.statusId;
      return statusId !== it.statusId || timelineColumn(own(it), data.today) !== col;
    },
    drop: (id, at: DropAt) => {
      const it = find(id);
      if (!it) return;
      if (at.zone === "tray") return move(it, it.statusId, { target: { kind: "none", value: null } });
      const [statusId, col] = at.zone.slice(2).split("|");
      if (at.zone.startsWith("c:")) return move(it, statusId, { target: targetForColumn(col, own(it), data.today) });
      const rest = column(statusId)
        .filter((x) => x.id !== id)
        .map((x) => x.id);
      let index: number | null = null;
      if (at.before && rest.includes(at.before)) index = rest.indexOf(at.before);
      else if (at.after && rest.includes(at.after)) index = rest.indexOf(at.after) + 1;
      move(it, statusId, { index });
    },
  });

  /* ---------- render ---------- */

  const api: RoadmapApi = { data, statusById, areaById, column, move, nudge, edit, archive, restore, remove, quickAdd, arrived };
  const team = active.filter((i) => i.visibility === "team").length;
  const counts = { all: active.length, feature: active.filter((i) => i.type === "feature").length, bug: active.filter((i) => i.type === "bug").length };
  const editing = editor ? find(editor.id) : undefined;
  const looping = loop ? find(loop.id) : undefined;
  const firstProgress = data.statuses.find((x) => x.kind === "progress")?.id ?? data.statuses[0]?.id;
  const zero = zeroSt && statusById.has(zeroSt) ? zeroSt : firstProgress;

  const toolbar = (
    <div className={s.tools}>
      <label className={s.search}>
        <span className="sr">Search items</span>
        <Icon name="search" />
        <input ref={searchRef} type="search" placeholder="Search items" autoComplete="off" value={q} onChange={(ev) => setQ(ev.target.value)} />
        {q && (
          <button
            type="button"
            className={iconButtonClass(s.clear)}
            aria-label="Clear search"
            onClick={() => {
              setQ("");
              searchRef.current?.focus();
            }}
          >
            <Icon name="close" />
          </button>
        )}
      </label>
      <div className={s.segs}>
        <Segmented
          label="Show"
          className={s.typeSeg}
          value={type}
          onChange={setType}
          options={[
            { value: "all", label: "All", count: counts.all },
            { value: "feature", label: "Features", count: counts.feature },
            { value: "bug", label: "Bugs", count: counts.bug },
          ]}
        />
        <div className={`${seg.sg} ${seg.seg} ${s.viewSeg}`} role="group" aria-label="View">
          {VIEWS.map((v) => (
            <button key={v.value} type="button" className={`${seg.piece} ${view === v.value ? seg.on : ""}`} aria-pressed={view === v.value} title={`${v.label} view`} onClick={() => setView(v.value)}>
              <PieceLayers>
                <Icon name={v.icon} fill="auto" />
                <span className={s.vl}>{v.label}</span>
              </PieceLayers>
            </button>
          ))}
        </div>
      </div>
    </div>
  );

  let body;
  if (!active.length) {
    body = (
      <EmptyState
        title="Start your roadmap"
        tone="violet"
        actions={
          <div className={s.zeroBox}>
            {zero && <QuickAdd statusId={zero} id="qa-zero" placeholder="What are you working on?" big />}
            <div className={s.zeroChips} role="radiogroup" aria-label="Status for the new item">
              {data.statuses.map((x) => (
                <button key={x.id} type="button" role="radio" className={`${s.zeroChip} sl`} data-tone={x.tone} aria-checked={x.id === zero} onClick={() => setZeroSt(x.id)}>
                  <StatusGlyph kind={x.kind} className={s.glyph} />
                  {x.label}
                </button>
              ))}
            </div>
          </div>
        }
      >
        Add the first thing you’re working on. Visitors see it on your public page, and you move it along as it grows.
      </EmptyState>
    );
  } else if (!shown.length) {
    const what = type === "bug" ? "bugs" : type === "feature" ? "features" : "items";
    body = (
      <EmptyState
        title={query ? `No ${what} match “${q.trim()}”` : `No ${what} on the roadmap`}
        actions={
          <>
            {query && (
              <button type="button" className={buttonClass("strong")} onClick={() => setQ("")}>
                <Icon name="close" />
                Clear search
              </button>
            )}
            {type !== "all" && (
              <button type="button" className={buttonClass("soft")} onClick={() => setType("all")}>
                Show all types
              </button>
            )}
          </>
        }
      >
        Try fewer words, or look across everything.
      </EmptyState>
    );
  } else if (view === "list") body = <ListView items={shown} filtered={filtered} />;
  else if (view === "timeline") body = <TimelineView items={shown} />;
  else body = <BlocksView items={shown} filtered={filtered} />;

  return (
    <RoadmapContext value={api}>
      <AdminPage
        title="Roadmap"
        quietTitle
        lede={
          active.length ? (
            <>
              <b>{active.length}</b> {active.length === 1 ? "item" : "items"} on the roadmap
              {team ? (
                <>
                  , <b>{team}</b> only your team can see
                </>
              ) : null}
              .
            </>
          ) : (
            "Nothing on the roadmap yet."
          )
        }
        toolbar={toolbar}
      >
        <div ref={stage}>
          <div key={`${view}-${type}`} className={s.stage}>
            {body}
          </div>
          <Archived items={archived} />
        </div>
      </AdminPage>

      {editor && editing && (
        <ItemEditor
          key={editor.key}
          open={editor.open}
          item={editing}
          data={data}
          start={editor.start}
          onClose={(draft, dirty) => {
            setEditor((e) => (e ? { ...e, open: false } : e));
            if (dirty)
              snack.show({
                message: `Your edits to “${draft.title.trim() || editing.title}” weren’t saved.`,
                action: { label: "Restore", onClick: () => find(editing.id) && setEditor({ id: editing.id, start: draft, open: true, key: nextKey() }) },
              });
          }}
          onClosed={() => setEditor((e) => (e && !e.open ? null : e))}
          onSave={(d, notify) => saveDraft(editing, d, notify)}
          onArchive={() => archive(editing)}
          onDelete={() => remove(editing)}
        />
      )}
      {loop && looping && statusById.get(loop.statusId) && (
        <LoopDialog
          key={loop.key}
          open={loop.open}
          item={looping}
          from={statusById.get(looping.statusId)!}
          to={statusById.get(loop.statusId)!}
          target={loop.opts.target ?? null}
          data={data}
          onCancel={() => setLoop((l) => (l ? { ...l, open: false } : l))}
          onClosed={() => setLoop((l) => (l && !l.open ? null : l))}
          onGo={(notify, shippedOn) => {
            setLoop((l) => (l ? { ...l, open: false } : l));
            doMove(looping, loop.statusId, loop.opts, notify, shippedOn);
          }}
        />
      )}
    </RoadmapContext>
  );
}
