/**
 * The admin's board switcher, the parts that are plain logic (src/components/admin/BoardSwitcher.tsx shows it,
 * src/lib/server/admin.ts picks the board, src/app/admin/actions.ts switches).
 */

export const ADMIN_SECTIONS = ["requests", "roadmap", "changelog", "settings"] as const;
export type AdminSectionName = (typeof ADMIN_SECTIONS)[number];

/**
 * The board this browser works on: the one its cookie names, if the user is still a member of it, else their first.
 * `rows` are the user's memberships, oldest board first. The cookie is only a preference: a board that isn't in
 * `rows` (someone else's, or one they were taken off) is never picked.
 */
export function pickBoard<T extends { board: { id: string } }>(rows: readonly T[], picked: string | undefined): T | undefined {
  return (picked ? rows.find((r) => r.board.id === picked) : undefined) ?? rows[0];
}

/**
 * Why a change sent for `sent` (the board the page was showing) can't go ahead, or null when it can. `current` is
 * this browser's current board; `memberOf` the boards the user is on. Changes only ever go to the board the page
 * shows, so a tab left on another board (switched in another tab, or the user was taken off it) is refused.
 */
export function staleBoard(sent: unknown, current: string, memberOf: readonly string[]): string | null {
  if (typeof sent === "string" && sent === current) return null;
  if (typeof sent === "string" && memberOf.includes(sent)) return "You switched boards in another tab. Reload to continue.";
  return "You’re not on this board’s team any more. Reload to continue.";
}

/**
 * Where the admin opens after switching boards: the same section you were on. A page about one thing on the old
 * board (a changelog post) goes to its section's list; anything else (health, the bare /admin) to Requests.
 */
export function switchPath(pathname: string): `/admin/${AdminSectionName}` {
  const [, root, section] = pathname.split("/");
  const known = root === "admin" && (ADMIN_SECTIONS as readonly string[]).includes(section);
  return `/admin/${known ? (section as AdminSectionName) : "requests"}`;
}

/** The host part of a board's public address, for display ("harbor.ductmap.app"). `/` on a self-hosted instance is
 * the instance's own address, `appUrl`. */
export function publicHost(publicUrl: string, appUrl: string): string {
  try {
    return new URL(publicUrl, appUrl).host;
  } catch {
    return publicUrl;
  }
}

/** The letter on a board's tile when it has no logo: the first letter or digit of its name. */
export function boardInitial(name: string): string {
  const ch = Array.from(name.normalize("NFC")).find((c) => /[\p{L}\p{N}]/u.test(c));
  return ch ? ch.toLocaleUpperCase() : "?";
}
