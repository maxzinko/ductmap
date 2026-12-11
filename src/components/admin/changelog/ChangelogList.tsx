"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { deletePost, makeDraft, restorePost } from "@/app/admin/changelog/actions";
import { isoDay, relative, shortDate } from "@/lib/format";
import type { AdminPost, ListData } from "@/lib/server/admin-changelog";
import { NOTE_TAG } from "@/lib/view";
import { AdminPage } from "../AdminPage";
import { Skeleton } from "../States";
import { buttonClass, iconButtonClass } from "../../ui/Button";
import { StatusChip } from "../../ui/Chips";
import { useConfirm } from "../../ui/ConfirmDialog";
import { Icon } from "../../ui/Icon";
import { Menu, MenuItem, MenuSeparator } from "../../ui/Menu";
import { Deco } from "../../ui/Shapes";
import { useSnackbar } from "../../ui/Snackbar";
import { ArtFill, LocalWhen, MiniTags, ShapeBadge, fmt, plural } from "./bits";
import s from "./Changelog.module.css";
import { useBoardId } from "@/components/admin/BoardPin";

/**
 * The Changelog list (prototype 33): a nudge when items shipped since the last post, drafts and scheduled posts as
 * tonal cards (only the team sees them), published posts as a grouped list, each in its own colour.
 */
export function ChangelogList({ data }: { data: ListData }) {
  const boardId = useBoardId();
  const snack = useSnackbar();
  const confirm = useConfirm();
  const [flash, setFlash] = useState<string | null>(null);

  // Coming back from the composer (…/changelog#post-<id>): show where the post went.
  useEffect(() => {
    const m = /^#post-(.+)$/.exec(window.location.hash);
    if (!m) return;
    window.history.replaceState(null, "", window.location.pathname);
    pulse(m[1]);
  }, []);

  function pulse(id: string) {
    setFlash(id);
    requestAnimationFrame(() => {
      const el = document.getElementById(`post-${id}`);
      el?.scrollIntoView({ block: "center", behavior: "auto" });
      el?.querySelector<HTMLElement>("a")?.focus({ preventScroll: true });
    });
    setTimeout(() => setFlash((f) => (f === id ? null : f)), 1700);
  }

  const posts = data.posts;
  const published = posts.filter((p) => p.status === "published").sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
  const next = posts
    .filter((p) => p.status !== "published")
    .sort((a, b) =>
      a.status !== b.status ? (a.status === "scheduled" ? -1 : 1) : a.status === "scheduled" ? (a.date ?? "").localeCompare(b.date ?? "") : b.edited.localeCompare(a.edited),
    );
  const nd = next.filter((p) => p.status === "draft").length;
  const ns = next.length - nd;

  async function toDraft(p: AdminPost) {
    const r = await makeDraft(boardId, p.id);
    if (!r.ok) return snack.show({ message: r.error });
    pulse(p.id);
    snack.show({
      message: p.status === "published" ? `Unpublished “${p.title}”. It’s a draft again.` : `Moved “${p.title || "Untitled post"}” to drafts.`,
      action: {
        label: "Undo",
        onClick: async () => {
          const u = await restorePost(boardId, p.id, { state: r.before });
          if (!u.ok) return snack.show({ message: u.error });
          pulse(p.id);
          snack.show({ message: p.status === "published" ? "Back on the changelog." : "Scheduled again." });
        },
      },
    });
  }

  async function remove(p: AdminPost) {
    const name = p.title || "Untitled post";
    const ok = await confirm({
      title: `Delete “${name}”?`,
      body: p.status === "published" ? "It comes off your public changelog. This can’t be undone." : "This can’t be undone.",
      confirmLabel: "Delete",
      confirmIcon: "delete",
      destructive: true,
    });
    if (!ok) return;
    const r = await deletePost(boardId, p.id);
    snack.show({ message: r.ok ? `Deleted “${name}”.` : r.error });
  }

  const menu = (p: AdminPost) => (
    <Menu
      label={`Actions for ${p.title || "Untitled post"}`}
      trigger={(t) => (
        <button {...t} type="button" className={iconButtonClass()} aria-label={`More for “${p.title || "Untitled post"}”`}>
          <Icon name="more_vert" />
        </button>
      )}
    >
      <MenuItem icon="edit" href={`/admin/changelog/${p.id}`} description={p.status === "published" ? "Fix a typo, nobody gets emailed" : undefined}>
        Edit
      </MenuItem>
      {p.status === "published" && (
        <MenuItem icon="open_in_new" onSelect={() => window.open(p.publicHref, "_blank", "noopener")}>
          View on the public page
        </MenuItem>
      )}
      {p.status !== "draft" && (
        <MenuItem icon="edit_note" onSelect={() => toDraft(p)} description={p.status === "published" ? "Takes it off the changelog" : "It won’t go out"}>
          {p.status === "published" ? "Unpublish" : "Move to drafts"}
        </MenuItem>
      )}
      <MenuSeparator />
      <MenuItem icon="delete" danger onSelect={() => remove(p)}>
        Delete
      </MenuItem>
    </Menu>
  );

  return (
    <AdminPage
      title="Changelog"
      quietTitle
      lede={
        <>
          <b>{published.length}</b> published, <b>{ns}</b> scheduled, <b>{nd}</b> draft{nd === 1 ? "" : "s"}.{" "}
          {data.subscribers ? (
            <>
              <b>{fmt(data.subscribers)}</b> {data.subscribers === 1 ? "person gets" : "people get"} your posts by email.
            </>
          ) : (
            "Nobody gets them by email yet."
          )}
        </>
      }
      toolbar={
        <Link className={buttonClass("filled", "lg", s.newBtn)} href="/admin/changelog/new">
          <Icon name="add" />
          New post
        </Link>
      }
    >
      {data.nudge && <Nudge nudge={data.nudge} boardId={data.boardId} today={data.today} />}

      {next.length > 0 && (
        <>
          <h2 className={s.secT}>
            Drafts and scheduled<small>Only you and your team can see these</small>
          </h2>
          <div className={s.next}>
            {next.map((p) => (
              <article
                key={p.id}
                id={`post-${p.id}`}
                className={`${s.pc} ${s.morphy} ${p.art.mode === "none" ? s.pcNoArt : ""} ${flash === p.id ? s.flash : ""}`}
                data-tone={p.art.color}
              >
                {p.art.mode !== "none" && (
                  <div className={`${s.pcArt} ${p.art.mode === "image" ? s.pcArtImg : ""}`}>
                    <ArtFill art={p.art} />
                  </div>
                )}
                <span className={s.pchip}>
                  <Icon name={p.status === "scheduled" ? "schedule" : "edit_note"} />
                  {p.status === "scheduled" ? "Scheduled" : "Draft"}
                </span>
                <h3 className={s.pcT}>
                  <Link className={s.cardLink} href={`/admin/changelog/${p.id}`}>
                    {p.title || "Untitled post"}
                  </Link>
                </h3>
                <p className={s.pcM}>
                  {p.status === "scheduled" && p.date ? (
                    <LocalWhen iso={p.date}>
                      {(when) => `Goes out ${when} · emails ${plural(data.subscribers + p.voters, "person", "people")}`}
                    </LocalWhen>
                  ) : (
                    `Edited ${relative(isoDay(new Date(p.edited)), data.today)}${p.editedBy ? ` by ${p.editedBy}` : ""}`
                  )}
                </p>
                <div className={s.pcFoot}>
                  <MiniTags tags={p.tags} />
                  <span className={s.grow} />
                  {menu(p)}
                </div>
              </article>
            ))}
          </div>
        </>
      )}

      <h2 className={s.secT}>
        Published<small>Live on {data.publicHost}</small>
      </h2>
      {published.length ? (
        <ul className={s.plist}>
          {published.map((p) => (
            <li key={p.id} id={`post-${p.id}`} className={`${s.pr} ${s.morphy} ${flash === p.id ? s.flash : ""}`}>
              <span className={`${s.thumb} ${p.art.mode === "none" ? s.thumbNone : ""}`} data-tone={p.art.color}>
                <ArtFill art={p.art} slice />
              </span>
              <div className={s.prMain}>
                <h3 className={s.prT}>
                  <Link className={s.cardLink} href={`/admin/changelog/${p.id}`}>
                    {p.title}
                  </Link>
                </h3>
                <div className={s.prM}>
                  {p.version && <span className={s.vp}>v{p.version}</span>}
                  {p.date && <time dateTime={p.date}>{shortDate(isoDay(new Date(p.date)), true)}</time>}
                  {p.tags.map((t) => (
                    <span key={t} className={s.dt}>
                      <i data-tone={NOTE_TAG[t].tone} />
                      {NOTE_TAG[t].label}
                    </span>
                  ))}
                  {p.items.length > 0 && <span>· {plural(p.items.length, "linked item")}</span>}
                </div>
              </div>
              <div className={s.prActs}>
                <a
                  className={iconButtonClass(s.pvOut)}
                  href={p.publicHref}
                  target="_blank"
                  rel="noopener"
                  aria-label={`View “${p.title}” on the public page (opens in a new tab)`}
                  title="View on the public page"
                >
                  <Icon name="open_in_new" />
                </a>
                {menu(p)}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className={s.nothing}>Nothing published yet. Your first post shows up here.</p>
      )}
    </AdminPage>
  );
}

/* ---------- the nudge ---------- */

const NUDGE_KEY = (boardId: string) => `ductmap:changelog-nudge:${boardId}`;
const nudgeListeners = new Set<() => void>();
function readNudge(boardId: string): string | null {
  try {
    return window.localStorage.getItem(NUDGE_KEY(boardId));
  } catch {
    return null;
  }
}
function writeNudge(boardId: string, v: string | null) {
  try {
    if (v === null) window.localStorage.removeItem(NUDGE_KEY(boardId));
    else window.localStorage.setItem(NUDGE_KEY(boardId), v);
  } catch {
    // private window: "Not now" lasts until the page reloads
  }
  nudgeListeners.forEach((f) => f());
}

/** "3 items shipped since your last post". "Not now" hides it in this browser until something else ships. */
function Nudge({ nudge, boardId, today }: { nudge: NonNullable<ListData["nudge"]>; boardId: string; today: string }) {
  const snack = useSnackbar();
  const key = nudge.items.map((i) => i.id).join(",");
  const [hiddenHere, setHiddenHere] = useState(false);
  const stored = useSyncExternalStore(
    (f) => {
      nudgeListeners.add(f);
      return () => nudgeListeners.delete(f);
    },
    () => readNudge(boardId),
    () => null,
  );
  if (stored === key || hiddenHere) return null;
  const n = nudge.items.length;
  return (
    <section className={`${s.nudge} ${s.morphy}`} data-tone="green" aria-labelledby="nudge-h">
      <Deco shape={["cookie12", "burst12"]} className={`${s.deco} ${s.nudgeDeco}`} />
      <ShapeBadge icon="rocket_launch" />
      <div>
        <h2 id="nudge-h">
          {plural(n, "item")} shipped since your last post
        </h2>
        <p>
          {nudge.last && (
            <>
              “{nudge.last.title}” went out {relative(nudge.last.date, today)}.{" "}
            </>
          )}
          Tell people what’s new{nudge.voters ? (
            <>
              , and close the loop with the <b>{fmt(nudge.voters)}</b> {nudge.voters === 1 ? "voter" : "voters"} waiting on {n === 1 ? "it" : "these"}.
            </>
          ) : (
            "."
          )}
        </p>
        <div className={s.chiprow}>
          {nudge.items.map((i) => (
            <StatusChip key={i.id} status={{ kind: "done", label: i.title, tone: i.tone }} onFill />
          ))}
        </div>
      </div>
      <div className={s.nudgeAct}>
        <button
          type="button"
          className={buttonClass("text", "md", s.inkText)}
          onClick={() => {
            setHiddenHere(true);
            writeNudge(boardId, key);
            snack.show({
              message: "Hidden until something else ships.",
              action: {
                label: "Undo",
                onClick: () => {
                  setHiddenHere(false);
                  writeNudge(boardId, null);
                },
              },
            });
          }}
        >
          Not now
        </button>
        <Link className={buttonClass("strong")} href="/admin/changelog/new">
          <Icon name="edit" />
          Write a post
        </Link>
      </div>
    </section>
  );
}

export function ChangelogListSkeleton() {
  return (
    <AdminPage title="Changelog" quietTitle>
      <div aria-busy="true" aria-label="Loading the changelog" style={{ display: "grid", gap: 16 }}>
        <div className={s.next}>
          <Skeleton height={212} radius={28} />
          <Skeleton height={212} radius={28} />
        </div>
        {[0, 1, 2].map((k) => (
          <Skeleton key={k} height={100} radius={k === 0 ? "28px 28px 6px 6px" : 6} />
        ))}
      </div>
    </AdminPage>
  );
}
