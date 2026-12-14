import "server-only";
import { and, asc, count, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { AdminError, type Actor, type Board } from "./admin";
import { generateKey, hashKey, prefixOf, sameHash, type KeyScope } from "./agent-keys";
import { appUrl } from "./instance";
import { LIMITS as ABUSE_LIMITS } from "./limits";

/**
 * API keys in the database: making, listing and revoking them (Settings → AI agents), and checking the key an AI
 * agent sends to the MCP server (src/lib/server/mcp).
 *
 * A key works while it isn't revoked and the teammate who made it is still on the board's team. It's checked on
 * every request, nothing is cached, so revoking a key (or taking its maker off the team) stops it at once. The key
 * itself never reaches a log: only its prefix does.
 */

const { apiKeys, boards, members, users } = schema;

/** How many keys a board can have at once. */
export const MAX_KEYS = 20;
/** Requests to the MCP server per key per minute, and changes (write tools) per key per minute. */
export const LIMITS = { requests: ABUSE_LIMITS.agentRequests, writes: ABUSE_LIMITS.agentWrites } as const;

/** Where agents connect: the MCP server on this instance's address (ductmap.com in the cloud). */
export const mcpUrl = () => `${appUrl()}/api/mcp`;

export type AgentKeyRow = {
  id: string;
  name: string;
  prefix: string;
  scope: KeyScope;
  createdAt: string;
  createdBy: string | null;
  lastUsedAt: string | null;
};

/** The board's working keys, newest first. Never the hash. */
export async function listKeys(boardId: string): Promise<AgentKeyRow[]> {
  const rows = await db
    .select({
      id: apiKeys.id,
      name: apiKeys.name,
      prefix: apiKeys.prefix,
      scope: apiKeys.scope,
      createdAt: apiKeys.createdAt,
      createdBy: users.name,
      lastUsedAt: apiKeys.lastUsedAt,
    })
    .from(apiKeys)
    .leftJoin(users, eq(users.id, apiKeys.createdById))
    .where(and(eq(apiKeys.boardId, boardId), isNull(apiKeys.revokedAt)))
    .orderBy(sql`${apiKeys.createdAt} desc`, asc(apiKeys.id));
  return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString(), lastUsedAt: r.lastUsedAt?.toISOString() ?? null }));
}

const keyInput = z.object({
  name: z
    .string()
    .transform((s) => s.replace(/\s+/g, " ").trim())
    .pipe(z.string().min(1, "Give the key a name, like the assistant that will use it.").max(40, "Keep the name under 40 characters.")),
  scope: z.enum(["read", "write"], "Pick what the key can do."),
});

/** Makes a key for `actor`'s board. Returns the key itself: the only time anyone sees it. */
export async function createKey(actor: Actor & { user: { id: string } }, input: { name: string; scope: KeyScope }): Promise<{ key: string; row: AgentKeyRow }> {
  const { name, scope } = keyInput.parse(input);
  const boardId = actor.board.id;
  const live = await db
    .select({ name: apiKeys.name })
    .from(apiKeys)
    .where(and(eq(apiKeys.boardId, boardId), isNull(apiKeys.revokedAt)));
  if (live.length >= MAX_KEYS) throw new AdminError(`A board can have ${MAX_KEYS} keys. Revoke one you don’t use first.`);
  if (live.some((k) => k.name.toLowerCase() === name.toLowerCase()))
    throw Object.assign(new Error(), { issues: [{ message: `There’s already a key called “${name}”. Pick another name.`, path: ["name"] }] });
  // The prefix is unique; a clash (one in four billion) just draws again.
  for (let attempt = 0; ; attempt++) {
    const made = generateKey();
    try {
      const [row] = await db
        .insert(apiKeys)
        .values({ boardId, name, scope, prefix: made.prefix, hash: made.hash, createdById: actor.user.id })
        .returning();
      return {
        key: made.key,
        row: { id: row.id, name, prefix: row.prefix, scope, createdAt: row.createdAt.toISOString(), createdBy: actor.user.name, lastUsedAt: null },
      };
    } catch (error) {
      if ((error as { code?: string }).code !== "23505" || attempt >= 3) throw error;
    }
  }
}

/** Revokes a key of this board. It stops working with the next request. Returns its name, or null if it was gone. */
export async function revokeKey(boardId: string, id: string): Promise<string | null> {
  const keyId = z.uuid("That key is gone. Reload the page.").parse(id);
  const [row] = await db
    .update(apiKeys)
    .set({ revokedAt: new Date() })
    .where(and(eq(apiKeys.id, keyId), eq(apiKeys.boardId, boardId), isNull(apiKeys.revokedAt)))
    .returning({ name: apiKeys.name });
  return row?.name ?? null;
}

export async function keyCount(boardId: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(apiKeys)
    .where(and(eq(apiKeys.boardId, boardId), isNull(apiKeys.revokedAt)));
  return row?.n ?? 0;
}

/* ---------- the MCP server's side ---------- */

/**
 * An agent with a working key: the key and the one board it may touch. `madeBy` is the role on the board of whoever
 * made the key, now: board settings (`update_settings`) need an owner's or an admin's key.
 */
export type Principal = { key: { id: string; name: string; prefix: string; scope: KeyScope; madeBy: "owner" | "admin" | "editor" }; board: Board };

/** Something to compare with when no key matched, so a miss takes as long as a wrong key. */
const NOTHING = hashKey("dm_live_none");

/**
 * The key behind a Bearer token, if it works: well formed, not revoked, its hash matches (compared in constant
 * time), whoever made it is still on the board's team, and the board isn't suspended (scripts/suspend-board.mts).
 * Null otherwise.
 */
export async function authenticate(token: string | null): Promise<Principal | null> {
  if (!token) return null;
  const prefix = prefixOf(token);
  if (!prefix) return null;
  const [row] = await db
    .select({ key: apiKeys, board: boards, role: members.role })
    .from(apiKeys)
    .innerJoin(boards, eq(boards.id, apiKeys.boardId))
    .innerJoin(members, and(eq(members.boardId, apiKeys.boardId), eq(members.userId, apiKeys.createdById)))
    .where(and(eq(apiKeys.prefix, prefix), isNull(apiKeys.revokedAt)))
    .limit(1);
  const given = hashKey(token);
  if (!row) {
    sameHash(NOTHING, given);
    return null;
  }
  if (!sameHash(row.key.hash, given) || row.board.suspendedAt) return null;
  const { id, name, scope } = row.key;
  return { key: { id, name, prefix: row.key.prefix, scope, madeBy: row.role }, board: row.board };
}

/**
 * Counts one request (or one change) against the key's per-minute limit, and marks the key used. The window lives
 * on the key's row, so the limit holds across every server process. A revoked key counts as over the limit.
 */
export async function countUse(keyId: string, kind: "requests" | "writes"): Promise<{ ok: true } | { ok: false; retryAfter: number }> {
  const fresh = sql`(${apiKeys.windowStart} is null or ${apiKeys.windowStart} <= now() - interval '1 minute')`;
  const bump = (col: typeof apiKeys.windowRequests | typeof apiKeys.windowWrites, mine: boolean) =>
    mine ? sql`case when ${fresh} then 1 else ${col} + 1 end` : sql`case when ${fresh} then 0 else ${col} end`;
  const [row] = await db
    .update(apiKeys)
    .set({
      windowStart: sql`case when ${fresh} then now() else ${apiKeys.windowStart} end`,
      windowRequests: bump(apiKeys.windowRequests, kind === "requests"),
      windowWrites: bump(apiKeys.windowWrites, kind === "writes"),
      ...(kind === "requests" ? { lastUsedAt: sql`now()` } : {}),
    })
    .where(and(eq(apiKeys.id, keyId), isNull(apiKeys.revokedAt)))
    .returning({ requests: apiKeys.windowRequests, writes: apiKeys.windowWrites, start: apiKeys.windowStart });
  if (!row) return { ok: false, retryAfter: 60 };
  if (row[kind] <= LIMITS[kind]) return { ok: true };
  const left = 60 - Math.floor((Date.now() - (row.start?.getTime() ?? Date.now())) / 1000);
  return { ok: false, retryAfter: Math.max(1, Math.min(60, left)) };
}

/** The actor an agent's changes run as: no user, the key's name, and the key itself for the history. */
export function agentActor(p: Principal): Actor {
  return { board: p.board, user: { id: null, name: p.key.name, email: null }, key: { id: p.key.id, name: p.key.name } };
}
