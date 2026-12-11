import { cacheLife, cacheTag } from "next/cache";
import { asc, eq, or } from "drizzle-orm";
import { db, schema } from "@/db";

export type Board = typeof schema.boards.$inferSelect;

/** Strip the port: "localhost:3000" → "localhost". */
function hostname(host: string) {
  return host.replace(/:\d+$/, "");
}

/**
 * Finds the board a host serves.
 * - A board's own domain always wins (roadmap.harbor.app).
 * - Cloud: `<slug>.<ROOT_DOMAIN>` (harbor.ductmap.app).
 * - Self-hosted: any other host gets the instance's first board, so `localhost:3000` just works.
 */
export async function boardForHost(rawHost: string): Promise<Board | null> {
  "use cache";
  cacheLife("minutes");
  const host = hostname(decodeURIComponent(rawHost));
  // "boards" refreshes every host when a board is created, so a fresh instance stops showing "no board".
  cacheTag(`host:${host}`, "boards");
  const board = await findBoard(host);
  if (board) cacheTag(`board:${board.id}`);
  return board;
}

/** The same lookup without the cache, for the proxy (which runs outside a render). `host` may include a port. */
export async function findBoard(rawHost: string): Promise<Board | null> {
  const host = hostname(rawHost);
  const root = process.env.ROOT_DOMAIN;
  const slug = root && host.endsWith(`.${root}`) ? host.slice(0, -root.length - 1) : null;

  const match = await db.query.boards.findFirst({
    where: slug
      ? or(eq(schema.boards.customDomain, host), eq(schema.boards.slug, slug))
      : eq(schema.boards.customDomain, host),
  });
  if (match) return match;

  if ((process.env.DUCTMAP_MODE ?? "self") === "self") {
    const first = await db.query.boards.findFirst({ orderBy: asc(schema.boards.createdAt) });
    return first ?? null;
  }
  return null;
}
