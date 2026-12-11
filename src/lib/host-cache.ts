/**
 * The proxy's memory of which hosts have a board, and the board's live custom domain (src/proxy.ts), kept here so
 * custom domain changes in the same process can drop an entry at once (src/lib/server/domains.ts: the custom host and
 * the board's free link). On Vercel the proxy runs apart from the actions and the cron, so it can't be told: entries
 * are kept only briefly, 15 seconds for a board, 10 for "no board". That's also how soon a suspension (or its undo)
 * reaches the public pages.
 */
export type HostEntry = { board: boolean; domain: string | null; suspended: boolean; at: number };

export const hostCache = new Map<string, HostEntry>();

export const hostTtl = (e: HostEntry) => (e.board ? 15_000 : 10_000);

/** Forgets these hosts (any port). */
export function forgetHosts(...hosts: string[]) {
  for (const key of hostCache.keys()) if (hosts.includes(key.replace(/:\d+$/, ""))) hostCache.delete(key);
}
