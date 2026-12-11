"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { deletePost, draftWithAi, makeDraft, publishPost, restorePost, savePost, updatePost, type PostContent } from "@/app/admin/changelog/actions";
import {
  artToStored,
  itemTag,
  lineId,
  nextVersion,
  sortTags,
  splitBody,
  templateDraft,
  serializeBody,
  type ArtState,
  type DraftLine,
} from "@/lib/changelog-draft";
import { isoDay, longDate, relative, shortDate } from "@/lib/format";
import { escapeInline, type NoteTag, type ProseBlock } from "@/lib/post-body";
import type { ComposerData, PostStatus } from "@/lib/server/admin-changelog";
import type { PostView } from "@/lib/view";
import { adminPageStyles } from "../AdminPage";
import { Skeleton } from "../States";
import { Button, buttonClass, iconButtonClass } from "../../ui/Button";
import { useConfirm } from "../../ui/ConfirmDialog";
import { Icon } from "../../ui/Icon";
import { Menu, MenuItem, MenuSeparator } from "../../ui/Menu";
import { Segmented } from "../../ui/Segmented";
import { useSnackbar } from "../../ui/Snackbar";
import { artView, useClient, whenLabel } from "./bits";
import { EmailDialog, PublishDialog, type PublishMode } from "./dialogs";
import { sinceIds } from "./Picker";
import { AiBox, ArtSection, ItemsSection, LinesSection, NotifySection, WhenSection, WordsSection } from "./sections";
import { Preview } from "./Preview";
import { Start } from "./Start";
import s from "./Changelog.module.css";
import { useBoardId } from "@/components/admin/BoardPin";

export type Draft = {
  id: string | null;
  status: PostStatus | "new";
  title: string;
  prose: ProseBlock[];
  lines: DraftLine[];
  tags: NoteTag[];
  version: string;
  items: string[];
  art: ArtState;
  when: "now" | "schedule";
  /** Local date and time for "Schedule". */
  sdate: string;
  stime: string;
  notify: { subscribers: boolean; voters: boolean };
  /** Published: when it went out; scheduled: when it goes (ISO). */
  date: string | null;
};

const pad = (n: number) => String(n).padStart(2, "0");
const localDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localTime = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** Quick picks for scheduling: next Monday, next Tuesday, the Monday after, at 09:00. */
export function quickDays(now = new Date()): string[] {
  const at = (add: number) => {
    const d = new Date(now);
    d.setDate(d.getDate() + add);
    return localDay(d);
  };
  const toMon = ((8 - now.getDay()) % 7) || 7;
  const toTue = ((9 - now.getDay()) % 7) || 7;
  return [at(toMon), at(toTue), at(toMon + 7)].sort();
}

const contentOf = (d: Draft): PostContent => ({
  title: d.title.trim(),
  body: serializeBody(d.prose, d.lines),
  version: d.version.trim(),
  tags: d.tags,
  items: d.items,
  art: artToStored(d.art) as PostContent["art"],
});
const contentSig = (d: Draft) => JSON.stringify(contentOf(d));
const hasContent = (d: Draft) => !!(d.title.trim() || d.prose.length || d.lines.some((l) => l.text.trim()) || d.items.length);
const RESTORE = (id: string) => `ductmap:changelog-restore:${id}`;

/**
 * The post composer (prototype 33): editor on the left, the live public card on the right (a Write / Preview switch
 * below 900px). New posts start with "What shipped?". Drafts and scheduled posts save themselves as you type; a
 * published post changes only with "Update post". Publishing asks once, with who hears about it, then offers Undo.
 */
export function Composer(props: { data: ComposerData; picked: string[] | null }) {
  // Dates and times are the viewer's own (scheduling, "today"), so the composer renders in the browser only.
  const client = useClient();
  // A fresh composer on every push/replace navigation ("New post" again); back/forward restores the last one.
  const { bfcacheId } = useRouter();
  return client ? <ComposerIn key={bfcacheId} {...props} /> : <ComposerSkeleton />;
}

function ComposerSkeleton() {
  return (
    <div className={adminPageStyles.page} aria-busy="true" aria-label="Loading the post">
      <div style={{ display: "grid", gap: 16, maxWidth: 820, margin: "8px auto 0" }}>
        <Skeleton height={56} radius={28} />
        <Skeleton height={360} radius={28} />
      </div>
    </div>
  );
}

function ComposerIn({ data, picked }: { data: ComposerData; picked: string[] | null }) {
  const boardId = useBoardId();
  const router = useRouter();
  const snack = useSnackbar();
  const confirm = useConfirm();
  const p = data.post;
  const since = useMemo(() => sinceIds(data.items, data.lastPublished?.date ?? null, p?.id ?? null), [data.items, data.lastPublished, p?.id]);

  const [draft, setDraft] = useState<Draft>(() => initialDraft(data));
  const [step, setStep] = useState<"start" | "compose">(p ? "compose" : "start");
  const [startPicks, setStartPicks] = useState<string[]>(() => picked ?? since);
  const [banner, setBanner] = useState(0);
  const [bodyKey, setBodyKey] = useState(0);
  const [pane, setPane] = useState<"write" | "preview">("write");
  const [saved, setSaved] = useState(() => (p ? contentSig(initialDraft(data)) : ""));
  const savedRef = useRef(saved);
  const [saving, setSaving] = useState<"idle" | "saving" | "error">("idle");
  const [dialog, setDialog] = useState<null | { kind: "publish"; mode: PublishMode } | { kind: "email" }>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiDone, setAiDone] = useState(false);
  const [aiPlay, setAiPlay] = useState(0);
  const [tone, setTone] = useState<"friendly" | "concise" | "detailed">("friendly");

  // Next keeps a page we navigate away from (hidden, in <Activity>). An open modal <dialog> in it would leave the
  // next page inert, so close it as we're hidden.
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = root.current;
    return () => {
      el?.querySelectorAll("dialog[open]").forEach((x) => (x as HTMLDialogElement).close());
      setDialog(null);
      setDialogOpen(false);
    };
  }, [step]);

  const d = draft;
  const live = d.status === "published";
  const autosaves = d.status !== "published";
  const dirty = contentSig(d) !== saved;
  const linked = d.items.map((id) => data.items.find((i) => i.id === id)).filter((i) => !!i);

  // A published post's unsaved edits, kept for Undo after leaving (see leave()).
  useEffect(() => {
    if (!p) return;
    try {
      const raw = sessionStorage.getItem(RESTORE(p.id));
      if (!raw) return;
      sessionStorage.removeItem(RESTORE(p.id));
      // eslint-disable-next-line react-hooks/set-state-in-effect -- restoring once from storage after an Undo
      setDraft(JSON.parse(raw) as Draft);
      setBodyKey((k) => k + 1);
    } catch {
      // nothing to restore
    }
  }, [p]);

  const update = useCallback((patch: Partial<Draft> | ((d: Draft) => Partial<Draft>)) => {
    setDraft((cur) => ({ ...cur, ...(typeof patch === "function" ? patch(cur) : patch) }));
  }, []);

  /* ---------- autosave ---------- */
  const latest = useRef(d);
  useLayoutEffect(() => {
    latest.current = d;
  });
  const inflight = useRef<Promise<string | null> | null>(null);

  const save = useCallback(async (): Promise<string | null> => {
    const cur = latest.current;
    if (cur.status === "published") return cur.id;
    if (inflight.current) await inflight.current;
    const now = latest.current;
    const sig = contentSig(now);
    if (now.id && sig === savedRef.current) return now.id;
    if (!now.id && !hasContent(now)) return null;
    setSaving("saving");
    const run = savePost(boardId, now.id, contentOf(now)).then((r) => {
      if (!r.ok) {
        setSaving("error");
        snack.show({ message: r.error });
        return now.id;
      }
      savedRef.current = sig;
      setSaved(sig);
      setSaving("idle");
      if (!now.id) {
        setDraft((c) => ({ ...c, id: r.id, status: c.status === "new" ? "draft" : c.status }));
        window.history.replaceState(null, "", `/admin/changelog/${r.id}`);
      }
      return r.id;
    });
    inflight.current = run;
    try {
      return await run;
    } finally {
      if (inflight.current === run) inflight.current = null;
    }
  }, [snack, boardId]);

  useEffect(() => {
    if (step !== "compose" || !autosaves || !dirty) return;
    if (!d.id && !hasContent(d)) return;
    const t = setTimeout(save, 1200);
    return () => clearTimeout(t);
  }, [d, step, autosaves, dirty, save]);

  // Leaving with a pending change: save on the way out (drafts), warn on reload/close.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      const cur = latest.current;
      if (contentSig(cur) !== savedRef.current && (cur.id || hasContent(cur))) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      const cur = latest.current;
      if (cur.status !== "published" && contentSig(cur) !== savedRef.current && (cur.id || hasContent(cur))) void savePost(boardId, cur.id, contentOf(cur));
    };
  }, [boardId]);

  /* ---------- items, lines, tags ---------- */
  const toggleItem = (id: string) =>
    update((c) => {
      if (c.items.includes(id)) return { items: c.items.filter((x) => x !== id), lines: c.lines.filter((l) => l.itemId !== id) };
      const it = data.items.find((i) => i.id === id);
      if (!it) return {};
      const tag = itemTag(it);
      return {
        items: [...c.items, id],
        lines: [...c.lines, { id: lineId(), tag, text: it.title, itemId: id }],
        tags: sortTags([...c.tags, tag]),
      };
    });

  /* ---------- start ---------- */
  const write = () => {
    const chosen = startPicks.map((id) => data.items.find((i) => i.id === id)).filter((i) => !!i);
    const t = templateDraft(chosen, data.versions);
    update({ title: t.title, prose: t.prose, lines: t.lines, tags: t.tags, version: t.version, items: chosen.map((i) => i.id) });
    setBanner(chosen.length);
    setBodyKey((k) => k + 1);
    setStep("compose");
    window.scrollTo({ top: 0 });
  };
  const blank = () => {
    setBanner(0);
    setStep("compose");
    window.scrollTo({ top: 0 });
    requestAnimationFrame(() => document.querySelector<HTMLInputElement>("[data-f='title']")?.focus());
  };

  /* ---------- AI ---------- */
  async function runAi() {
    if (!d.items.length || aiBusy) return;
    const snap = { title: d.title, prose: d.prose, lines: d.lines, version: d.version };
    setAiBusy(true);
    const r = await draftWithAi(boardId, d.items, tone);
    setAiBusy(false);
    if (!r.ok) return snack.show({ message: r.error });
    update((c) => ({
      title: r.draft.title,
      prose: r.draft.paragraphs.map((t) => ({ kind: "p" as const, text: escapeInline(t) })),
      lines: c.lines.map((l) => (l.itemId && r.draft.lines[l.itemId] ? { ...l, text: r.draft.lines[l.itemId] } : l)),
      version: c.version || nextVersion(data.versions),
    }));
    setBodyKey((k) => k + 1);
    setAiDone(true);
    setAiPlay((k) => k + 1);
    snack.show({
      message: `Gemini wrote a draft from ${d.items.length === 1 ? "1 item" : `${d.items.length} items`}. Read it through before you publish.`,
      action: {
        label: "Undo",
        onClick: () => {
          update(snap);
          setBodyKey((k) => k + 1);
          setAiDone(false);
          snack.show({ message: "Back to what you had." });
        },
      },
    });
  }

  /* ---------- publish ---------- */
  const scheduleAt = () => new Date(`${d.sdate}T${d.stime || "09:00"}`);
  const mode: PublishMode = live ? "update" : d.when === "schedule" ? "schedule" : "publish";

  function validate(): boolean {
    if (d.title.trim().length < 2) {
      snack.show({ message: "Give it a title first." });
      setPane("write");
      requestAnimationFrame(() => {
        const t = document.querySelector<HTMLInputElement>("[data-f='title']");
        t?.focus();
        t?.scrollIntoView({ block: "center" });
      });
      return false;
    }
    if (!d.prose.length && !d.lines.some((l) => l.text.trim())) {
      snack.show({ message: "Add a few words or a line about what changed." });
      setPane("write");
      requestAnimationFrame(() => document.querySelector<HTMLElement>("[data-f='body']")?.focus());
      return false;
    }
    if (mode === "schedule" && !(scheduleAt().getTime() > Date.now() + 60_000)) {
      snack.show({ message: "Pick a time in the future." });
      return false;
    }
    return true;
  }

  const openDialog = (next: NonNullable<typeof dialog>) => {
    setDialog(next);
    setDialogOpen(true);
  };

  async function commit(m: PublishMode) {
    const content = contentOf(d);
    const title = d.title.trim();
    if (m === "update") {
      const r = await updatePost(boardId, d.id!, content);
      if (!r.ok) return snack.show({ message: r.error });
      afterCommit(d.id!);
      snack.show({
        message: `Updated “${title}”.`,
        action: { label: "Undo", onClick: () => undo(d.id!, { state: r.before.state, content: r.before.content }, "Update undone.") },
      });
      return;
    }
    const at = m === "schedule" ? scheduleAt() : null;
    const r = await publishPost(boardId, d.id, content, { when: m === "schedule" ? "schedule" : "now", publishAt: at?.toISOString() ?? null, notify: d.notify });
    if (!r.ok) return snack.show({ message: r.error });
    savedRef.current = contentSig(d);
    afterCommit(r.id);
    snack.show({
      message: m === "publish" ? `Published “${title}”.` : `Scheduled for ${whenLabel(at!)}.`,
      action: {
        label: "Undo",
        onClick: () =>
          undo(
            r.id,
            { state: r.before },
            m === "publish" ? "Unpublished. No emails went out, and it’s a draft again." : r.before.status === "scheduled" ? "Back to the earlier time." : "Unscheduled. It’s a draft again.",
          ),
      },
    });
  }

  function afterCommit(id: string) {
    setSaved(contentSig(latest.current));
    savedRef.current = contentSig(latest.current);
    setDialogOpen(false);
    router.push(`/admin/changelog#post-${id}`);
  }

  async function undo(id: string, input: Parameters<typeof restorePost>[2], message: string) {
    const r = await restorePost(boardId, id, input);
    snack.show({ message: r.ok ? message : r.error });
  }

  /* ---------- leave, unpublish, delete ---------- */
  async function leave() {
    const cur = latest.current;
    if (cur.status === "published" && contentSig(cur) !== savedRef.current) {
      const kept = cur;
      savedRef.current = contentSig(cur); // don't save it on the way out
      snack.show({
        message: `Your changes to “${cur.title || "this post"}” weren’t saved.`,
        action: {
          label: "Undo",
          onClick: () => {
            try {
              sessionStorage.setItem(RESTORE(kept.id!), JSON.stringify(kept));
            } catch {
              // storage off: the post opens as it was
            }
            router.push(`/admin/changelog/${kept.id}`);
          },
        },
      });
      router.push(`/admin/changelog#post-${cur.id}`);
      return;
    }
    const id = await save();
    if (id && !cur.id) snack.show({ message: "Saved as a draft." });
    else if (id && cur.status === "scheduled" && contentSig(cur) !== saved) snack.show({ message: "Saved. Still scheduled." });
    router.push(id ? `/admin/changelog#post-${id}` : "/admin/changelog");
  }

  async function saveDraftNow() {
    if (d.status === "scheduled") {
      const r = await makeDraft(boardId, d.id!);
      if (!r.ok) return snack.show({ message: r.error });
      await save();
      update({ status: "draft", when: "now", date: null });
      snack.show({
        message: "Moved to drafts. It won’t go out.",
        action: {
          label: "Undo",
          onClick: async () => {
            const u = await restorePost(boardId, d.id!, { state: r.before });
            if (!u.ok) return snack.show({ message: u.error });
            update({ status: "scheduled", when: "schedule", date: r.before.publishAt });
            snack.show({ message: "Scheduled again." });
          },
        },
      });
      return;
    }
    if (!hasContent(d)) return snack.show({ message: "Write something first." });
    const id = await save();
    if (id) snack.show({ message: "Draft saved. Only your team can see it." });
  }

  async function unpublish() {
    const r = await makeDraft(boardId, d.id!);
    if (!r.ok) return snack.show({ message: r.error });
    update({ status: "draft", when: "now", date: null, notify: { subscribers: true, voters: true } });
    snack.show({
      message: live ? "Unpublished. It’s a draft again." : "Moved to drafts. It won’t go out.",
      action: {
        label: "Undo",
        onClick: async () => {
          const u = await restorePost(boardId, d.id!, { state: r.before });
          if (!u.ok) return snack.show({ message: u.error });
          router.refresh();
          snack.show({ message: live ? "Back on the changelog." : "Scheduled again." });
        },
      },
    });
  }

  async function remove() {
    const name = d.title.trim() || "Untitled post";
    const ok = await confirm({
      title: `Delete “${name}”?`,
      body: live ? "It comes off your public changelog. This can’t be undone." : "This can’t be undone.",
      confirmLabel: "Delete",
      confirmIcon: "delete",
      destructive: true,
    });
    if (!ok) return;
    savedRef.current = contentSig(latest.current); // nothing to save on the way out
    const r = await deletePost(boardId, d.id!);
    if (!r.ok) return snack.show({ message: r.error });
    snack.show({ message: `Deleted “${name}”.` });
    router.push("/admin/changelog");
  }

  /* ---------- the preview's view of the post ---------- */
  const cardDate = live && d.date ? isoDay(new Date(d.date)) : mode === "schedule" ? d.sdate : data.today;
  const view: PostView = {
    id: d.id ?? "new",
    version: d.version.trim().replace(/^v/i, "") || null,
    title: d.title.trim(),
    tags: d.tags,
    date: { iso: cardDate, short: shortDate(cardDate), long: longDate(cardDate), ago: cardDate > data.today ? "soon" : relative(cardDate, data.today) },
    prose: d.prose,
    notes: d.lines.filter((l) => l.text.trim()).map((l) => ({ tag: l.tag, text: l.text.trim() })),
    items: linked.map((i) => ({ id: i.id, title: i.title, statusId: i.statusId })),
    tone: d.art.color,
    art: artView(d.art),
  };

  if (step === "start")
    return (
      <div className={adminPageStyles.page} ref={root}>
        <Start
          items={data.items}
          since={since}
          picked={startPicks}
          lastDate={data.lastPublished?.date ?? null}
          onToggle={(id) => setStartPicks((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]))}
          onWrite={write}
          onBlank={blank}
        />
      </div>
    );

  const savedLabel =
    saving === "saving" ? "Saving…" : saving === "error" ? "Couldn’t save" : live ? (dirty ? "Unsaved changes" : "") : d.id ? (dirty ? "Unsaved changes" : "All changes saved") : "";

  return (
    <div className={`${adminPageStyles.page} ${s.cp}`} ref={root}>
      <div className={s.cpHead}>
        <Link
          className={buttonClass("text", "md", s.cpBack)}
          href="/admin/changelog"
          onClick={(e) => {
            e.preventDefault();
            void leave();
          }}
        >
          <Icon name="arrow_back" />
          <span>Changelog</span>
        </Link>
        <HeadChip d={d} />
        <span className={s.cpSaved} aria-live="polite">
          {savedLabel}
        </span>
        <span className={s.grow} />
        <Segmented
          className={s.paneSeg}
          label="Show"
          value={pane}
          onChange={setPane}
          options={[
            { value: "write", label: "Write" },
            { value: "preview", label: "Preview" },
          ]}
        />
        <div className={s.cpActs}>
          {d.status !== "published" && (
            <Button variant="outlined" onClick={saveDraftNow}>
              {d.status === "scheduled" ? "Move to drafts" : "Save draft"}
            </Button>
          )}
          <Button variant="filled" onClick={() => validate() && openDialog({ kind: "publish", mode })} data-primary="">
            <Icon name={mode === "update" ? "check" : mode === "schedule" ? "schedule" : "send"} />
            {mode === "update" ? "Update post" : mode === "schedule" ? "Schedule…" : "Publish…"}
          </Button>
          {d.id && (
            <Menu
              label="Post actions"
              className={s.cpMore}
              trigger={(t) => (
                <button {...t} type="button" className={iconButtonClass(s.cpMore)} aria-label="More for this post">
                  <Icon name="more_vert" />
                </button>
              )}
            >
              {live && (
                <MenuItem icon="open_in_new" onSelect={() => window.open(`${data.publicHref}#entry-${d.id}`, "_blank", "noopener")}>
                  View on the public page
                </MenuItem>
              )}
              {d.status !== "draft" && (
                <MenuItem icon="edit_note" onSelect={unpublish} description={live ? "Takes it off the changelog" : "It won’t go out"}>
                  {live ? "Unpublish" : "Move to drafts"}
                </MenuItem>
              )}
              {d.status !== "draft" && <MenuSeparator />}
              <MenuItem icon="delete" danger onSelect={remove}>
                Delete
              </MenuItem>
            </Menu>
          )}
        </div>
      </div>

      {banner > 0 && (
        <div className={s.banner} data-tone="green" role="status">
          <span className={s.ic}>
            <Icon name="rocket_launch" fill />
          </span>
          <span>
            <b>A first draft from {banner === 1 ? "1 shipped item" : `${banner} shipped items`}.</b>
            <small>Built from the item descriptions, no AI involved. Make it yours.</small>
          </span>
          <button type="button" className={iconButtonClass()} onClick={() => setBanner(0)} aria-label="Dismiss">
            <Icon name="close" />
          </button>
        </div>
      )}

      <div className={s.split} data-show={pane}>
        <div className={s.ed}>
          <ItemsSection d={d} data={data} since={since} onToggle={toggleItem} />
          <AiBox n={d.items.length} enabled={data.ai} busy={aiBusy} done={aiDone} tone={tone} onTone={setTone} onRun={runAi} />
          <WordsSection d={d} data={data} update={update} bodyKey={bodyKey} generating={aiBusy} play={aiPlay} onToast={(m) => snack.show({ message: m })} />
          <LinesSection d={d} data={data} update={update} play={aiPlay} />
          <ArtSection d={d} update={update} />
          <WhenSection d={d} update={update} quick={quickDays()} />
          <NotifySection d={d} data={data} update={update} linked={linked} onEmail={() => openDialog({ kind: "email" })} />
        </div>
        <div className={s.pvCol}>
          <Preview post={view} statuses={data.statuses} host={data.publicHost} live={live} onEmail={() => openDialog({ kind: "email" })} />
        </div>
      </div>

      {dialog?.kind === "publish" && (
        <PublishDialog
          open={dialogOpen}
          onClose={() => setDialogOpen(false)}
          onClosed={() => setDialog(null)}
          onCommit={() => commit(dialog.mode)}
          mode={dialog.mode}
          title={d.title.trim()}
          version={view.version ?? ""}
          tone={d.art.color}
          when={dialog.mode === "schedule" ? `Goes out ${whenLabel(scheduleAt())}` : dialog.mode === "update" ? `Live since ${d.date ? shortDate(isoDay(new Date(d.date)), true) : "earlier"}` : "Goes live now"}
          host={data.publicHost}
          subscribers={data.subscribers}
          items={linked}
          notify={d.notify}
        />
      )}
      {dialog?.kind === "email" && (
        <EmailDialog
          open={dialogOpen}
          onClose={() => setDialogOpen(false)}
          onClosed={() => setDialog(null)}
          mail={data.mail}
          subscribers={data.subscribers}
          items={linked}
          postId={d.id ?? null}
          title={d.title.trim()}
          version={view.version ?? ""}
          dateIso={cardDate}
          body={contentOf(d).body}
          tags={d.tags}
          art={d.art}
          live={live}
        />
      )}
    </div>
  );
}

function HeadChip({ d }: { d: Draft }) {
  if (d.status === "published")
    return (
      <span className={s.cpSt} data-tone="green">
        <Icon name="public" />
        Published{d.date ? ` · ${shortDate(isoDay(new Date(d.date)))}` : ""}
      </span>
    );
  if (d.status === "scheduled")
    return (
      <span className={s.cpSt} data-tone="amber">
        <Icon name="schedule" />
        Scheduled{d.date ? ` · ${whenLabel(new Date(d.date))}` : ""}
      </span>
    );
  return (
    <span className={s.cpSt} data-tone="violet">
      <Icon name="edit_note" />
      {d.status === "draft" ? "Draft" : "New post"}
    </span>
  );
}

function initialDraft(data: ComposerData): Draft {
  const p = data.post;
  const [q] = quickDays();
  if (!p)
    return {
      id: null,
      status: "new",
      title: "",
      prose: [],
      lines: [],
      tags: [],
      version: "",
      items: [],
      art: data.newArt,
      when: "now",
      sdate: q,
      stime: "09:00",
      notify: { subscribers: true, voters: true },
      date: null,
    };
  const linked = p.items.map((id) => data.items.find((i) => i.id === id)).filter((i) => !!i);
  const { prose, lines } = splitBody(p.body, linked);
  const at = p.date ? new Date(p.date) : null;
  return {
    id: p.id,
    status: p.status,
    title: p.title,
    prose,
    lines,
    tags: p.tags,
    version: p.version,
    items: p.items,
    art: p.art,
    when: p.status === "scheduled" ? "schedule" : "now",
    sdate: p.status === "scheduled" && at ? localDay(at) : q,
    stime: p.status === "scheduled" && at ? localTime(at) : "09:00",
    // A published post already went out: emailing everyone again is a choice, off by default.
    notify: p.status === "published" ? { subscribers: false, voters: false } : { subscribers: true, voters: true },
    date: p.date,
  };
}
