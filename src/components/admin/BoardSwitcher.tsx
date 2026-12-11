"use client";

import { useEffect, useRef, useState, useTransition, type CSSProperties } from "react";
import { currentBoardId, switchBoard } from "@/app/admin/actions";
import { switchPath } from "@/lib/board-switch";
import { Icon } from "../ui/Icon";
import { Menu, MenuItem, MenuLabel, MenuSeparator } from "../ui/Menu";
import { useSnackbar } from "../ui/Snackbar";
import s from "./BoardSwitcher.module.css";

export type BoardOption = {
  id: string;
  name: string;
  /** Where its public page lives, without the scheme: harbor.ductmap.app. */
  host: string;
  /** Owner, Admin or Editor. */
  role: string;
  logoUrl: string | null;
  /** The letter on its tile when there's no logo. */
  initial: string;
  /** Its tile's colours from the board's brand colour (primary container), light and dark. */
  tile: { light: [string, string]; dark: [string, string] };
};

/** Tells the admin's other tabs in this browser that the current board changed (they reload). */
const CHANNEL = "ductmap-board";

/**
 * The board you're on, in the admin's top bar, and the menu to move to another one ("Your boards"), with New board
 * at the end in the cloud. Picking a board sets this browser's board cookie on the server (which checks you're on its
 * team), then reloads the admin on the same section, so nothing from the last board stays on screen.
 *
 * Every tab in the browser shares the cookie, so a switch in one tab would leave another showing the old board while
 * its actions went to the new one. The tab that switched tells the others, and a tab coming back into view asks the
 * server which board is current; either way a tab that shows the wrong board reloads.
 */
export function BoardSwitcher({ boards, currentId, newBoard }: { boards: BoardOption[]; currentId: string; newBoard: boolean }) {
  const snack = useSnackbar();
  const [pending, start] = useTransition();
  const button = useRef<HTMLButtonElement | null>(null);
  // The board this page was loaded with (like BoardPin): a switch re-renders the page with the new board's props
  // just before it reloads, and the bar should keep showing what the page shows.
  const [shownId] = useState(currentId);
  const current = boards.find((b) => b.id === shownId) ?? boards[0];
  useStaleTabCheck(shownId);

  const pick = (id: string) => {
    if (id === shownId || pending) return;
    start(async () => {
      const r = await switchBoard(id);
      if (!r.ok) {
        snack.show({ message: r.error });
        button.current?.focus({ preventScroll: true });
        return;
      }
      announce(id);
      let leaving = false;
      const gone = () => (leaving = true);
      window.addEventListener("pagehide", gone, { once: true });
      window.location.assign(switchPath(window.location.pathname));
      // Normally the page is replaced. If it's still here after a moment, the person chose "Stay" on the unsaved
      // changes warning: put the board back, so this tab's edits can still be saved where they belong.
      await new Promise((r) => setTimeout(r, 2500));
      if (leaving) return new Promise<void>(() => {});
      window.removeEventListener("pagehide", gone);
      const back = await switchBoard(shownId);
      if (back.ok) announce(shownId);
      snack.show({ message: back.ok ? "Still on this board. Save your changes, then switch." : back.error });
      button.current?.focus({ preventScroll: true });
    });
  };

  return (
    <Menu
      label="Your boards"
      align="start"
      className={s.menu}
      trigger={(p) => (
        <button
          {...p}
          ref={(el) => {
            button.current = el;
            if (typeof p.ref === "function") p.ref(el);
            else if (p.ref) p.ref.current = el;
          }}
          // While switching it stays focusable (aria-disabled, not disabled), so focus doesn't fall to the page.
          onClick={pending ? undefined : p.onClick}
          onKeyDown={pending ? undefined : p.onKeyDown}
          type="button"
          className={`${s.trigger} sl`}
          aria-label={`Board: ${current.name}, ${current.host}. Switch board`}
          aria-busy={pending || undefined}
          aria-disabled={pending || undefined}
        >
          <BoardTile board={current} />
          <span className={s.text}>
            <b>{current.name}</b>
            <small>{current.host}</small>
          </span>
          {pending ? <span className={s.spin} aria-hidden="true" /> : <Icon name="expand_more" className={s.chev} />}
        </button>
      )}
    >
      <MenuLabel>Your boards</MenuLabel>
      {boards.map((b) => (
        <MenuItem
          key={b.id}
          icon={<BoardTile board={b} small />}
          checked={b.id === shownId}
          description={
            <span className={s.meta}>
              <span className={s.host}>{b.host}</span>
              <span className={s.role}>
                <span aria-hidden="true">·</span>
                <span className="sr">,</span> {b.role}
              </span>
            </span>
          }
          onSelect={() => pick(b.id)}
        >
          {b.name}
        </MenuItem>
      ))}
      {newBoard && (
        <>
          <MenuSeparator />
          <MenuItem icon="add" tone="violet" href="/start">
            New board
          </MenuItem>
        </>
      )}
    </Menu>
  );
}

/** A board's logo, or its initial on a tile in its brand colour. Decorative: its name is always next to it. */
export function BoardTile({ board, small }: { board: Pick<BoardOption, "logoUrl" | "initial" | "tile">; small?: boolean }) {
  const cls = small ? `${s.tile} ${s.small}` : s.tile;
  if (board.logoUrl)
    // eslint-disable-next-line @next/next/no-img-element -- the owner's logo, from any storage host
    return <img className={`${cls} ${s.logo}`} src={board.logoUrl} alt="" />;
  const style = {
    "--tile-l": board.tile.light[0],
    "--tile-on-l": board.tile.light[1],
    "--tile-d": board.tile.dark[0],
    "--tile-on-d": board.tile.dark[1],
  } as CSSProperties;
  return (
    <span className={cls} style={style} aria-hidden="true">
      {board.initial}
    </span>
  );
}

function announce(id: string) {
  try {
    const ch = new BroadcastChannel(CHANNEL);
    ch.postMessage(id);
    ch.close();
  } catch {}
}

/** Reloads this tab when the browser's current board is no longer the one it shows. */
function useStaleTabCheck(shownId: string) {
  const asked = useRef(0);
  useEffect(() => {
    const reload = () => window.location.assign(switchPath(window.location.pathname));
    let ch: BroadcastChannel | null = null;
    try {
      ch = new BroadcastChannel(CHANNEL);
      ch.onmessage = (e) => e.data !== shownId && reload();
    } catch {}
    // Coming back to the tab (or the window): ask the server, at most every few seconds.
    const check = async () => {
      if (document.visibilityState !== "visible" || Date.now() - asked.current < 3000) return;
      asked.current = Date.now();
      try {
        const id = await currentBoardId();
        if (id && id !== shownId) reload();
      } catch {}
    };
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    window.addEventListener("pageshow", check);
    return () => {
      ch?.close();
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
      window.removeEventListener("pageshow", check);
    };
  }, [shownId]);
}
