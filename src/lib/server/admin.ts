import "server-only";
import { cache } from "react";
import { and, asc, count, eq, inArray } from "drizzle-orm";
import { revalidateTag, updateTag } from "next/cache";
import { cookies, headers } from "next/headers";
import { db, schema } from "@/db";
import { settingsWithDefaults } from "@/db/schema";
import { pickBoard, staleBoard } from "@/lib/board-switch";
import { appUrl } from "./instance";
import { currentUser, type Role, type TeamUser } from "./session";

/**
 * Shared plumbing for the admin's server actions and pages (prototypes 30, 32, 33, 34).
 *
 * The "current board" is the one picked in this browser (the `ductmap_board` cookie, which the board switcher and
 * /start set), if the user is a member of it; otherwise the first board they're on. A self-hosted instance usually
 * has one board.
 *
 * Every admin server action takes the board id the page was showing and starts with `forBoard(min, boardId)`, which
 * checks the session, that the id is still this browser's current board, and the role, and throws `AdminError`
 * with a sentence the page can show. After a change, call `refresh(boardId)` so the public page and the
 * admin's cached reads update.
 */

export class AdminError extends Error {}

export type Board = typeof schema.boards.$inferSelect;
export type AdminScope = {
  user: TeamUser;
  board: Board;
  role: Role;
  /** Every board the user is on, oldest first, the current one included. */
  boards: { board: Board; role: Role }[];
};

const RANK: Record<Role, number> = { editor: 0, admin: 1, owner: 2 };

export const atLeast = (role: Role, min: Role) => RANK[role] >= RANK[min];

/**
 * The signed-in user's current board and role, or null (signed out, or on no team). Read once per request: the admin
 * layout and the page under it share the result.
 */
export const adminScope = cache(async (): Promise<AdminScope | null> => {
  const user = await currentUser();
  if (!user) return null;
  return scopeFor(user, (await cookies()).get(BOARD_COOKIE)?.value);
});

/**
 * The scope for `user`, with `picked` as this browser's preferred board (the cookie). The cookie is checked against
 * the user's memberships on every request: a board they aren't on (someone else's, or one they were taken off)
 * falls back to their first board. `boards` lists every board they're on, for the switcher.
 */
export async function scopeFor(user: TeamUser, picked: string | undefined): Promise<AdminScope | null> {
  const rows = await db
    .select({ board: schema.boards, role: schema.members.role })
    .from(schema.members)
    .innerJoin(schema.boards, eq(schema.boards.id, schema.members.boardId))
    .where(eq(schema.members.userId, user.id))
    .orderBy(asc(schema.boards.createdAt), asc(schema.boards.id));
  const row = pickBoard(rows, picked);
  return row ? { user, board: row.board, role: row.role, boards: rows } : null;
}

/** The admin's current board, per browser. Pages and server actions read the same cookie, so they always agree. */
export const BOARD_COOKIE = "ductmap_board";

/**
 * Makes `boardId` this browser's current board. The cookie is only a preference (`adminScope()` checks membership on
 * every read), but callers check membership before setting it too. Server actions and route handlers only.
 */
export async function rememberBoard(boardId: string) {
  const https = appUrl().startsWith("https://") || (await headers()).get("x-forwarded-proto") === "https";
  (await cookies()).set(BOARD_COOKIE, boardId, { httpOnly: true, sameSite: "lax", secure: https, path: "/", maxAge: 60 * 60 * 24 * 365 });
}

/**
 * For server actions: the scope for `boardId`, the board the page sending the change was showing. Throws an
 * AdminError when signed out, on no board at all, when `boardId` isn't this browser's current board (switched in
 * another tab, or the user was taken off it), or when the role is below `min`. The cookie's fallback to the first
 * board is for rendering pages only: a change never lands on a board the page wasn't showing.
 */
export async function forBoard(min: Role, boardId: unknown): Promise<AdminScope> {
  const scope = await adminScope();
  if (!scope) {
    if (!(await currentUser())) throw new AdminError("Your session ended. Sign in again.");
    // Taken off every board. Reloading shows the no-team screen, or /start in the cloud.
    throw new AdminError("You’re not on any board’s team any more. Reload the page.");
  }
  const stale = staleBoard(
    boardId,
    scope.board.id,
    scope.boards.map((b) => b.board.id),
  );
  if (stale) throw new AdminError(stale);
  if (!atLeast(scope.role, min)) throw new AdminError(min === "owner" ? "Only the owner can do that." : "Ask an admin to do that.");
  return scope;
}

/** Refreshes everything cached for a board: its public page and the admin's reads. Server actions only. */
export function refresh(boardId: string) {
  updateTag(`board:${boardId}`);
}

/** Requests waiting for the team (new, or pending approval): the count on the Requests tab. Not cached, so it's
 * always current; a server action that calls `refresh(boardId)` re-renders it. */
export async function inboxCount(boardId: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(schema.requests)
    .where(and(eq(schema.requests.boardId, boardId), inArray(schema.requests.status, ["new", "pending"])));
  return row?.n ?? 0;
}

/** Where a board's public page lives: its own domain, its subdomain (cloud), or this instance's home page. */
export function publicUrl(board: { slug: string; customDomain?: string | null }) {
  if (board.customDomain) return `https://${board.customDomain}`;
  const root = process.env.ROOT_DOMAIN;
  if (process.env.DUCTMAP_MODE === "cloud" && root) return subdomainUrl(board.slug, root);
  return "/";
}

/** `<slug>.<root>` with APP_URL's scheme and port: https in production, http://…:3000 on a laptop. */
export function subdomainUrl(slug: string, root = process.env.ROOT_DOMAIN ?? "") {
  const app = new URL(process.env.APP_URL ?? "https://localhost");
  return `${app.protocol}//${slug}.${root}${app.port ? `:${app.port}` : ""}`;
}

export const boardSettings = (board: Board) => settingsWithDefaults(board.settings);

/**
 * Who makes a change on a board: a teammate in the admin (an `AdminScope` is one), or an AI agent with an API key
 * (src/lib/server/mcp). The shared changes in src/lib/server/ops take one, so both go through the same checks,
 * history and emails. An agent has no user: `user.id` and `user.email` are null and `user.name` is the key's name.
 */
export type Actor = {
  board: Board;
  user: { id: string | null; name: string; email: string | null };
  key?: { id: string; name: string } | null;
};

/** The name emails sign with: the teammate's, or none for an agent (emails then say "The <board> team"). */
export const signer = (actor: Actor) => (actor.key ? null : actor.user.name);

/**
 * Refreshes a board's cached pages after a change, and any `also` tags. A server action uses `updateTag`, so the
 * admin reads its own write; an agent's change comes through a route handler, where only `revalidateTag` works
 * (expired at once).
 */
export function refreshFor(actor: Actor, ...also: string[]) {
  for (const tag of [`board:${actor.board.id}`, ...also]) {
    if (actor.key) revalidateTag(tag, { expire: 0 });
    else updateTag(tag);
  }
}

type ActivityTarget = { itemId: string } | { requestId: string } | { postId: string };

/** Postgres's error code and constraint (Drizzle wraps the driver's error in `cause`). */
function pgError(error: unknown): { code?: string; constraint_name?: string } {
  const e = error as { code?: string; cause?: { code?: string } } | null;
  return (e?.code ? e : e?.cause) ?? {};
}

/**
 * Adds a line to an item's, request's or post's history, or the board's (`null`: what it was about is gone). An
 * agent's lines carry its key and the key's name. Pass a transaction as `tx` to log atomically with the change.
 *
 * Outside a transaction, a line for something deleted since (a request deleted right after a decision on it
 * committed) is skipped rather than failing the change it records: that history went with it.
 */
export async function logActivity(
  actor: Actor,
  target: ActivityTarget | null,
  kind: string,
  data: Record<string, unknown> = {},
  tx?: Pick<typeof db, "insert">,
) {
  try {
    await (tx ?? db).insert(schema.activity).values({
      boardId: actor.board.id,
      actorId: actor.user.id,
      apiKeyId: actor.key?.id ?? null,
      kind,
      data: actor.key ? { ...data, agent: actor.key.name } : data,
      ...target,
    });
  } catch (error) {
    const pg = pgError(error);
    const gone = pg.code === "23503" && /^activity_(item|request|post)_id_/.test(pg.constraint_name ?? "");
    if (tx || !target || !gone) throw error;
  }
}

/** The result shape every admin action returns: a sentence to show on failure, the field it's about if any. */
export type ActionResult<T extends object = object> = ({ ok: true } & T) | { ok: false; error: string; field?: string };

/** Wraps an action body: AdminErrors and zod errors become `{ ok: false }`, anything else is logged. */
export async function action<T extends object>(fn: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof AdminError) return { ok: false, error: error.message };
    const issues = (error as { issues?: { message: string; path: PropertyKey[] }[] }).issues;
    if (issues?.length) return { ok: false, error: issues[0].message, field: issues[0].path.join(".") };
    console.error("[ductmap] Admin action failed:", error);
    return { ok: false, error: "Something went wrong. The server log has details." };
  }
}
