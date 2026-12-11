"use client";

import { createContext, use, useState, type ReactNode } from "react";

const BoardContext = createContext("");

/**
 * The board this page was loaded with, for every admin server action to send along (`forBoard(min, boardId)` refuses
 * a change for any board but the browser's current one). Pinned on first render: when the board cookie changes
 * (a switch, here or in another tab) the server may re-render the page, but changes the user makes still name the
 * board they were looking at, so they're refused instead of landing on the other one. Switching reloads the page,
 * which pins the new board.
 */
export function BoardPin({ id, children }: { id: string; children: ReactNode }) {
  const [pinned] = useState(id);
  return <BoardContext value={pinned}>{children}</BoardContext>;
}

/** The board this admin page shows: the first argument of every admin server action. */
export function useBoardId(): string {
  return use(BoardContext);
}
