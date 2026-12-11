import type { Board } from "./board";

/** The Ductmap website. */
export const SITE = "https://ductmap.com";

/** Where a board's "made with Ductmap" link goes, self-hosted boards too; `ref` says which board sent the visitor. */
export const badgeHref = (slug: string) => `${SITE}/?ref=${encodeURIComponent(slug)}`;

/**
 * The board's own badge setting (Settings → General): what it chose, or by default on for self-hosted and off on Pro,
 * where having no badge is part of what's paid for.
 */
export const badgeSetting = (board: Pick<Board, "plan" | "settings">) => {
  const chosen = (board.settings as { badge?: boolean } | null)?.badge;
  return typeof chosen === "boolean" ? chosen : board.plan !== "paid";
};

/** Free cloud boards always show the badge; paid and self-hosted boards follow their setting. */
export const showsBadge = (board: Pick<Board, "plan" | "settings">) => board.plan === "free" || badgeSetting(board);
