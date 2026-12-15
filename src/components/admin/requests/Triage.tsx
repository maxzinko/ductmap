"use client";

import { useCallback, useEffect, useMemo, useOptimistic, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { acceptRequest, declineRequest, deleteRequest, editRequest, mergeRequest, moveRequest, saveDeclineTemplates, undoDecision } from "@/app/admin/requests/actions";
import type { DeclineTemplate } from "@/db/schema";
import { matcher } from "@/lib/similar";
import { AdminPage } from "../AdminPage";
import { Avatar } from "../Avatar";
import { EmptyState, Skeleton } from "../States";
import { Badge } from "../../ui/Badge";
import { buttonClass } from "../../ui/Button";
import { useConfirm } from "../../ui/ConfirmDialog";
import { Icon } from "../../ui/Icon";
import { LocalDate } from "../../ui/LocalDate";
import { PieceLayers, segmentedStyles as seg } from "../../ui/Segmented";
import { Deco } from "../../ui/Shapes";
import { useSnackbar } from "../../ui/Snackbar";
import { BugChip, DupChip, plural, RequestGlyph, StatusPill, ZeroArt } from "./bits";
import { Pane } from "./Detail";
import type { CommitStep, Flow } from "./Steps";
import { STATUS_META, type TriageData, type TriageRequest, type TriageStatus } from "./types";
import s from "./Triage.module.css";
import { useBoardId } from "@/components/admin/BoardPin";

type Filter = "new" | "review" | "all";
type Sort = "votes" | "new";

const FILTERS: { value: Filter; label: string }[] = [
  { value: "new", label: "New" },
  { value: "review", label: "Under review" },
  { value: "all", label: "All" },
];
const PANEL: Record<Filter, { tone: "blue" | "amber" | "violet"; name: string; say: string; glyph: TriageStatus | null; shape: [Parameters<typeof Deco>[0]["shape"][0], Parameters<typeof Deco>[0]["shape"][1]] }> = {
  new: { tone: "blue", name: "New", say: "Waiting for an answer", glyph: "new", shape: ["flower", "clover8"] },
  review: { tone: "amber", name: "Under review", say: "You’re sizing these up", glyph: "review", shape: ["sunny", "verysunny"] },
  all: { tone: "violet", name: "All requests", say: "Answered or not, newest decisions included", glyph: null, shape: ["cookie9", "flower"] },
};

/** New includes requests waiting for approval: both need the team. */
const inFilter = (r: Pick<TriageRequest, "status">, f: Filter) =>
  f === "all" ? true : f === "new" ? r.status === "new" || r.status === "pending" : r.status === "review";

const narrowQuery = "(max-width: 900px)";
function useNarrow() {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(narrowQuery);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia(narrowQuery).matches,
    () => false,
  );
}

/** A change to show at once: new fields for a request, or `remove` for one that's being deleted. */
type Patch = { id: string; patch?: Partial<TriageRequest>; remove?: true };

/**
 * The Requests screen: filter and sort in the head, the inbox, and the selected request with every decision one
 * click away. Decisions run as server actions; the list updates at once (optimistically), the next request is
 * selected, and a snackbar offers an Undo that really reverses the change.
 */
export function Triage({ data, open }: { data: TriageData; /** A request to show first (`?request=<id>`, e.g. from the roadmap editor). */ open?: string }) {
  const boardId = useBoardId();
  const start = open ? data.requests.find((r) => r.id === open) : undefined;
  const snack = useSnackbar();
  const confirm = useConfirm();
  const narrow = useNarrow();
  const [, startTransition] = useTransition();
  const [reqs, patch] = useOptimistic(data.requests, (state, p: Patch) =>
    p.remove ? state.filter((r) => r.id !== p.id) : state.map((r) => (r.id === p.id ? { ...r, ...p.patch } : r)),
  );
  const [filter, setFilter] = useState<Filter>(start && !inFilter(start, "new") ? "all" : "new");
  const [sort, setSort] = useState<Sort>("new");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<string | null>(start?.id ?? null);
  const [touched, setTouched] = useState(!!start);
  const [detail, setDetail] = useState(!!start); // narrow screens: the detail instead of the list
  const [flow, setFlow] = useState<Flow | null>(null);
  const [busy, setBusy] = useState(false);
  const [arrived, setArrived] = useState<string | null>(null);
  const [swap, setSwap] = useState(0);
  const [stats, setStats] = useState({ decided: 0, told: 0 });
  const [templates, setTemplates] = useState<DeclineTemplate[]>(data.templates);
  const searchRef = useRef<HTMLInputElement>(null);

  const byId = useMemo(() => new Map(reqs.map((r) => [r.id, r])), [reqs]);
  const m = useMemo(() => matcher([...data.requests.filter((r) => r.status !== "merged"), ...data.items]), [data.requests, data.items]);

  const counts = useMemo(() => {
    const c = { new: 0, review: 0, all: reqs.length, waiting: 0 };
    for (const r of reqs) {
      if (inFilter(r, "new")) {
        c.new++;
        c.waiting += r.votes;
      } else if (r.status === "review") c.review++;
    }
    return c;
  }, [reqs]);

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return reqs
      .filter((r) => inFilter(r, filter))
      .filter((r) => !needle || `${r.title} ${r.description} ${r.author}`.toLowerCase().includes(needle))
      .sort((a, b) => (sort === "new" ? b.created.iso.localeCompare(a.created.iso) || b.votes - a.votes : b.votes - a.votes || b.created.iso.localeCompare(a.created.iso)));
  }, [reqs, filter, sort, q]);

  const current = list.find((r) => r.id === sel) ?? list[0] ?? null;

  const select = useCallback(
    (id: string) => {
      setSel(id);
      setTouched(true);
      setFlow(null);
      setSwap((n) => n + 1);
      if (narrow) {
        setDetail(true);
        window.scrollTo({ top: 0 });
      }
    },
    [narrow],
  );

  /** The neighbour to select when `id` leaves the list: the next one, else the one before. */
  const neighbour = (id: string) => {
    const i = list.findIndex((r) => r.id === id);
    return (list[i + 1] ?? list[i - 1])?.id ?? null;
  };

  const undo = (key: string, r: TriageRequest) =>
    startTransition(async () => {
      const res = await undoDecision(boardId, key);
      if (!res.ok) {
        snack.show({ message: res.error });
        return;
      }
      setSel(r.id);
      setArrived(r.id);
      setFlow(null);
      if (r.status === "new") setStats((st) => ({ ...st, decided: Math.max(0, st.decided - 1) }));
      snack.show({ message: `Undone. “${r.title}” is back where it was.` });
    });

  /** Runs a decision: shows it at once, calls the server, then offers Undo (or says what went wrong). */
  const decide = (r: TriageRequest, next: Partial<TriageRequest>, call: () => Promise<{ ok: true; undo: string } | { ok: false; error: string }>, message: string, told = 0) => {
    setFlow(null);
    if (!inFilter({ ...r, ...next }, filter)) {
      setSel(neighbour(r.id));
      setSwap((n) => n + 1);
    }
    setBusy(true);
    startTransition(async () => {
      patch({ id: r.id, patch: next });
      const res = await call();
      setBusy(false);
      if (!res.ok) {
        setSel(r.id);
        snack.show({ message: res.error });
        return;
      }
      if ((r.status === "new" || r.status === "pending") && next.status && next.status !== "new")
        setStats((st) => ({ decided: st.decided + 1, told: st.told + told }));
      snack.show({ message, action: { label: "Undo", onClick: () => undo(res.undo, r) } });
    });
  };

  const commit: CommitStep = (step) => {
    const r = byId.get(step.rid);
    if (!r) return;
    if (step.kind === "accept") {
      const reply = step.reply.trim();
      const replyPatch = reply ? { reply: { text: reply, by: data.me } } : {};
      if (step.mode === "link") {
        const item = data.items.find((i) => i.id === step.itemId);
        decide(
          r,
          { status: "accepted", itemId: step.itemId, dup: null, ...replyPatch },
          () => acceptRequest(boardId, { id: r.id, reply, notify: step.notify, target: { mode: "link", itemId: step.itemId } }),
          `Accepted and linked to “${item?.title ?? "the roadmap item"}”.${step.notify ? ` ${plural(r.votes, "voter")} told.` : ""}`,
          step.notify ? r.votes : 0,
        );
      } else {
        const st = data.statuses.find((x) => x.id === step.statusId);
        decide(
          r,
          { status: "accepted", dup: null, ...replyPatch },
          () => acceptRequest(boardId, { id: r.id, reply, notify: step.notify, target: { mode: "create", title: step.title, type: step.type, statusId: step.statusId } }),
          `“${step.title.trim()}” is on the roadmap in ${st?.label ?? "the roadmap"}.${step.notify ? ` ${plural(r.votes, "voter")} told.` : ""}`,
          step.notify ? r.votes : 0,
        );
      }
    } else if (step.kind === "merge") {
      if (step.target.kind === "item") {
        // Merging into a roadmap item is accepting onto it: the voters join the item and hear when it ships.
        const item = data.items.find((i) => i.id === step.target.id);
        decide(
          r,
          { status: "accepted", itemId: step.target.id, dup: null },
          () => acceptRequest(boardId, { id: r.id, reply: "", notify: false, target: { mode: "link", itemId: step.target.id } }),
          `Merged into “${item?.title}”. ${(item?.votes ?? 0) + r.votes} votes there now.`,
        );
      } else {
        const t = byId.get(step.target.id);
        decide(
          r,
          { status: "merged", mergedIntoId: step.target.id, dup: null },
          () => mergeRequest(boardId, { id: r.id, targetId: step.target.id }),
          `Merged into “${t?.title}”. ${(t?.votes ?? 0) + r.votes} votes there now, and its voters get an email.`,
        );
      }
    } else if (step.kind === "decline") {
      decide(
        r,
        { status: "declined", declineReason: step.reason.trim(), dup: null },
        () => declineRequest(boardId, { id: r.id, reason: step.reason, template: step.template }),
        `Declined. ${r.author} gets your reason by email.`,
        1,
      );
    } else {
      const reply = step.reply.trim();
      const newReply = !!reply && reply !== (r.reply?.text ?? "");
      decide(
        r,
        { title: step.title.trim(), description: step.description.trim(), type: step.type, reply: reply ? { text: reply, by: newReply ? data.me : (r.reply?.by ?? data.me) } : null },
        () => editRequest(boardId, { id: r.id, title: step.title, description: step.description, type: step.type, reply }),
        newReply ? `Saved. Your reply is live, and ${plural(r.votes, "voter")} will get it by email.` : "Saved.",
      );
    }
  };

  const move = (r: TriageRequest, to: "approve" | "review" | "reopen") => {
    const status = to === "review" ? "review" : "new";
    const message = to === "approve" ? "Approved. It’s on the public page now." : to === "review" ? `Marked under review. ${plural(r.votes, "voter")} will hear by email.` : "Moved back to New.";
    decide(r, { status, ...(to === "reopen" ? { declineReason: null } : {}) }, () => moveRequest(boardId, { id: r.id, to }), message, to === "review" ? r.votes : 0);
  };

  /**
   * The requests deleting `r` takes with it: the ones merged into it, down the chain (deleteRequest in
   * src/lib/server/ops/requests.ts). None when it was merged into a request that's still here: they move there.
   */
  const duplicatesOf = (r: TriageRequest) => {
    if (r.status === "merged" && r.mergedIntoId && byId.has(r.mergedIntoId)) return 0;
    const found = new Set<string>([r.id]);
    for (let grew = true; grew; ) {
      grew = false;
      for (const q of reqs)
        if (q.mergedIntoId && found.has(q.mergedIntoId) && !found.has(q.id)) {
          found.add(q.id);
          grew = true;
        }
    }
    return found.size - 1;
  };

  /** Delete for good, after a yes: no Undo here, since its votes and history go with it. */
  const remove = async (r: TriageRequest) => {
    // Pending and merged requests aren't on the public page.
    const where = r.status === "pending" || r.status === "merged" ? "It leaves your inbox" : "It comes off your inbox and the public page";
    const what = r.votes > 0 ? ` with its ${plural(r.votes, "vote")} and history` : " with its history";
    const n = duplicatesOf(r);
    const dupes = n === 0 ? "" : n === 1 ? ", and the request merged into it" : `, and the ${n} requests merged into it`;
    const item = r.status === "accepted" && r.itemId ? " The roadmap item it’s on stays." : "";
    const instead = r.status === "new" || r.status === "review" || r.status === "pending" ? " To answer the author instead, decline it." : "";
    const ok = await confirm({
      title: `Delete “${r.title}”?`,
      body: `${where}${what}${dupes}. Nobody is emailed.${item}${instead} This can’t be undone.`,
      confirmLabel: "Delete",
      confirmIcon: "delete",
      destructive: true,
    });
    if (!ok) return;
    setFlow(null);
    setSel(neighbour(r.id));
    setSwap((n) => n + 1);
    setBusy(true);
    startTransition(async () => {
      patch({ id: r.id, remove: true });
      const res = await deleteRequest(boardId, { id: r.id });
      setBusy(false);
      if (!res.ok) {
        setSel(r.id);
        snack.show({ message: res.error });
        return;
      }
      snack.show({ message: `Deleted “${r.title}”.` });
    });
  };

  const saveTemplates = (list: DeclineTemplate[]) => {
    setTemplates(list);
    startTransition(async () => {
      const res = await saveDeclineTemplates(boardId, list);
      if (!res.ok) snack.show({ message: res.error });
    });
  };

  // Escape closes a step; "/" jumps to search; j / k walk the list.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const a = document.activeElement as HTMLElement | null;
      const typing = !!a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName));
      if (e.key === "Escape" && flow && !e.defaultPrevented) {
        if (a?.closest("[role=status], [role=menu], [role=dialog]")) return;
        e.preventDefault();
        setFlow(null);
        return;
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "/") {
        e.preventDefault();
        if (narrow) setDetail(false);
        searchRef.current?.focus();
      } else if ((e.key === "j" || e.key === "k") && list.length && !flow) {
        const i = current ? list.indexOf(current) : -1;
        const next = list[Math.min(list.length - 1, Math.max(0, i + (e.key === "j" ? 1 : -1)))];
        if (next && next !== current) {
          e.preventDefault();
          select(next.id);
          document.getElementById(`row-${next.id}`)?.scrollIntoView({ block: "nearest" });
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [flow, list, current, narrow, select]);

  // The arrival animation plays once.
  useEffect(() => {
    if (!arrived) return;
    const t = setTimeout(() => setArrived(null), 600);
    return () => clearTimeout(t);
  }, [arrived]);

  const p = PANEL[filter];
  const zero = filter === "new" && counts.new === 0;
  const showDetail = narrow && detail && !!current;

  const lede =
    counts.new > 0 ? (
      <>
        <b>{counts.new}</b> new request{counts.new === 1 ? "" : "s"}, <b>{counts.waiting}</b> {counts.waiting === 1 ? "person" : "people"} waiting to hear back.
      </>
    ) : (
      "All caught up. Every request has an answer."
    );

  const toolbar = (
    <>
      <div className={`${seg.sg} ${seg.seg}`} role="group" aria-label="Show">
        {FILTERS.map((f) => {
          const on = f.value === filter;
          return (
            <button
              key={f.value}
              type="button"
              className={`${seg.piece} ${on ? seg.on : ""}`}
              aria-pressed={on}
              onClick={() => {
                if (on) return;
                setFilter(f.value);
                setFlow(null);
                setDetail(false);
                setSwap((n) => n + 1);
              }}
            >
              <PieceLayers>
                <span>{f.label}</span>
                <Badge count={counts[f.value]} variant="tonal" className={s.n} />
              </PieceLayers>
            </button>
          );
        })}
      </div>
      <div className={s.sortRow}>
        <span className={s.sortL} aria-hidden="true">
          Sort
        </span>
        <div className={`${seg.sg} ${seg.seg}`} role="group" aria-label="Sort by">
          {(
            [
              ["votes", "Votes"],
              ["new", "Newest"],
            ] as const
          ).map(([v, label]) => (
            <button key={v} type="button" className={`${seg.piece} ${sort === v ? seg.on : ""}`} aria-pressed={sort === v} onClick={() => setSort(v)}>
              <PieceLayers>
                <span>{label}</span>
              </PieceLayers>
            </button>
          ))}
        </div>
      </div>
    </>
  );

  return (
    <AdminPage title="Requests" lede={lede} toolbar={toolbar} quietTitle headClassName={s.head}>
      {zero ? (
        <EmptyState
          tone="green"
          size="lg"
          title="Inbox zero"
          art={<ZeroArt />}
          shapes={["cookie9", "flower"]}
          className={s.zero}
          actions={
            <>
              <button type="button" className={buttonClass("strong")} onClick={() => setFilter("all")}>
                <Icon name="inbox" />
                See all requests
              </button>
              <a className={buttonClass("soft")} href={data.publicUrl} target="_blank" rel="noopener">
                <Icon name="open_in_new" />
                View public page
              </a>
            </>
          }
        >
          {stats.decided ? (
            <>
              You answered <b>{stats.decided}</b> request{stats.decided === 1 ? "" : "s"}
              {stats.told ? (
                <>
                  {" "}
                  and <b>{stats.told}</b> voter{stats.told === 1 ? "" : "s"} heard back
                </>
              ) : null}
              . Every request has an answer.
            </>
          ) : (
            "Every request has an answer. Enjoy the quiet."
          )}
        </EmptyState>
      ) : (
        <div className={s.tri} data-pd={showDetail ? 1 : 0}>
          <section className={s.inbox} data-tone={p.tone} data-morph="" aria-labelledby="inbox-h">
            <Deco shape={p.shape} className={s.panelDeco} />
            <header className={s.panelHead}>
              <div className={s.panelN} aria-hidden="true">
                {list.length}
              </div>
              <h2 className={s.panelName} id="inbox-h">
                {p.glyph && <RequestGlyph status={p.glyph} size={20} />}
                <span>{p.name}</span>
                <span className="sr">, {list.length}</span>
              </h2>
              <p className={s.panelSay}>{p.say}</p>
            </header>
            <label className={s.search}>
              <span className="sr">Search requests</span>
              <Icon name="search" />
              <input ref={searchRef} type="search" placeholder="Search requests" value={q} autoComplete="off" onChange={(e) => setQ(e.target.value)} />
              {q ? (
                <button type="button" className={`${s.clear} sl`} aria-label="Clear search" onClick={() => (setQ(""), searchRef.current?.focus())}>
                  <Icon name="close" />
                </button>
              ) : (
                <kbd aria-hidden="true">/</kbd>
              )}
            </label>
            {list.length ? (
              <ul className={s.list}>
                {list.map((r) => {
                  const on = r.id === current?.id && (!narrow || touched);
                  return (
                    <li key={r.id} id={`row-${r.id}`} className={[s.row, "sl", "sl--soft", on && s.sel, r.id === arrived && s.arrive].filter(Boolean).join(" ")}>
                      <span className={s.vc} data-tone={STATUS_META[r.status].tone} aria-hidden="true">
                        <Icon name="shift" />
                        <b>{r.votes}</b>
                      </span>
                      <div className={s.rowMain}>
                        <div className={s.rowTop}>
                          {(filter === "all" || r.status === "pending") && <StatusPill status={r.status} small />}
                          {r.dup && <DupChip />}
                          {r.type === "bug" && <BugChip />}
                        </div>
                        <h3 className={s.rowT}>
                          <button type="button" className={s.rowLink} aria-current={on || undefined} onClick={() => select(r.id)}>
                            {r.title}
                            <span className="sr">, {plural(r.votes, "vote")}</span>
                          </button>
                        </h3>
                        {r.description && <p className={s.rowEx}>{r.description}</p>}
                        <div className={s.rowMeta}>
                          <Avatar name={r.author} size={24} />
                          <span>{r.author}</span>
                          <span aria-hidden="true">·</span>
                          <span title={r.created.long}>
                            <LocalDate date={r.created} show="ago" />
                          </span>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className={s.empty}>{q.trim() ? `Nothing matches “${q.trim()}”.` : filter === "review" ? "Nothing under review right now." : "No requests yet."}</p>
            )}
          </section>

          <Pane
            key={`${current?.id}-${swap}`}
            r={current}
            data={data}
            byId={byId}
            m={m}
            position={current ? { at: list.indexOf(current) + 1, of: list.length } : null}
            flow={flow && flow.rid === current?.id ? flow : null}
            busy={busy}
            templates={templates}
            onTemplates={saveTemplates}
            onOpen={(kind, preset) => current && setFlow({ kind, rid: current.id, preset })}
            onCancel={() => setFlow(null)}
            onCommit={commit}
            onMove={move}
            onDelete={(r) => void remove(r)}
            onBack={() => {
              setDetail(false);
              setFlow(null);
              requestAnimationFrame(() => {
                const row = current && document.getElementById(`row-${current.id}`);
                row?.scrollIntoView({ block: "center" });
                row?.querySelector("button")?.focus({ preventScroll: true });
              });
            }}
          />
        </div>
      )}
    </AdminPage>
  );
}

/** While the inbox loads: the page head, then a tonal block of row placeholders beside the detail pane. */
export function TriageLoading() {
  return (
    <AdminPage title="Requests" lede={<Skeleton width={300} height={20} radius={6} />} quietTitle headClassName={s.head}>
      <div className={s.tri} data-pd={0} aria-busy="true" aria-label="Loading requests">
        <section className={s.inbox} data-tone="blue">
          <div className={s.panelHead}>
            <Skeleton width={64} height={54} radius={12} />
            <Skeleton width={120} height={28} radius={8} style={{ marginTop: 14 }} />
          </div>
          <div className={s.list}>
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} height={128} radius={i === 0 ? "20px 20px 6px 6px" : 6} />
            ))}
          </div>
        </section>
        <div className={s.pane}>
          <Skeleton height={220} radius={20} style={{ margin: 8 }} />
          <Skeleton height={120} radius={20} style={{ margin: "16px 24px 24px" }} />
        </div>
      </div>
    </AdminPage>
  );
}
