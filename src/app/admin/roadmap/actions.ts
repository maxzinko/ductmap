"use server";

import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import type { Target } from "@/components/admin/roadmap/model";
import { action, AdminError, forBoard, logActivity, refresh, type ActionResult } from "@/lib/server/admin";
import * as ops from "@/lib/server/ops/roadmap";
import { erase, indexOf, itemState, loadArea, loadItem, loadStatus, opId, place, uuid, type ChangeResult, type Item, type ItemState } from "@/lib/server/ops/roadmap";
import { cancelGroup } from "@/lib/server/outbox";

/**
 * The admin roadmap's changes (prototype 32). Editors and up can do all of them. The changes an AI agent can make
 * too (add, move, edit, archive) live in src/lib/server/ops/roadmap.ts; these check the session and the board with
 * `forBoard`, then call them.
 *
 * Every change logs to the item's history and refreshes the board. Each history line carries `data.op`, one id per
 * change, and the change returns it with the item's state from before; Undo hands both back to `restoreItem` (or
 * the matching inverse), which puts the item back and removes that change's lines, so an undone change leaves no
 * trace and an undone status email is never recorded as sent.
 *
 * Delete can be undone too: the item, its votes, request links, changelog links and history are kept as a snapshot
 * in a history line of their own (kind "item.deleted", no item), and `undeleteItem` puts them all back. Snapshots
 * older than a day are cleared whenever something else is deleted.
 */

const { items, statuses, areas, activity, votes, requests, postItems, posts, visitors, users } = schema;

export type { ItemState };

/* ---------- quick add ---------- */

export async function quickAdd(boardId: string, input: { title: string; statusId: string; type: "feature" | "bug" }): Promise<ActionResult<{ id: string }>> {
  return action(async () => ops.createItem(await forBoard("editor", boardId), { title: input.title, statusId: input.statusId, type: input.type }));
}

/** Undo for quick add: the item was just made, so it goes for good. */
export async function discardItem(boardId: string, input: { id: string }): Promise<ActionResult> {
  return action(async () => {
    const scope = await forBoard("editor", boardId);
    const { id } = z.object({ id: uuid }).parse(input);
    await db.delete(items).where(and(eq(items.boardId, scope.board.id), eq(items.id, id)));
    refresh(scope.board.id);
    return { ok: true };
  });
}

/* ---------- moving: drag and drop, the status menu, the timeline ---------- */

/**
 * Moves an item to a status (at `index`, or the top when it changes status; null keeps its place), optionally with a
 * new target (timeline drops) and a ship date (the move-to-shipped dialog). `notify` is the "Email voters this time"
 * switch.
 */
export async function moveItem(boardId: string, input: {
  id: string;
  statusId: string;
  index?: number | null;
  target?: Target;
  shippedOn?: string | null;
  notify?: boolean;
}): Promise<ChangeResult> {
  return action(async () => ops.moveItem(await forBoard("editor", boardId), input));
}

/* ---------- the item editor ---------- */

export async function saveItem(boardId: string, input: {
  id: string;
  title: string;
  description: string;
  type: "feature" | "bug";
  statusId: string;
  areaId: string | null;
  target: Target;
  visibility: "public" | "team";
  shippedOn: string | null;
  notify: boolean;
}): Promise<ChangeResult> {
  return action(async () => ops.saveItem(await forBoard("editor", boardId), input));
}

/** Undo for a move, a reorder or an editor save: the item goes back to `state`, and that change's history goes. */
export async function restoreItem(boardId: string, input: { id: string; state: ItemState; op: string }): Promise<ActionResult> {
  return action(async () => {
    const scope = await forBoard("editor", boardId);
    const { id, state, op } = z.object({ id: uuid, state: itemState, op: z.union([opId, z.literal("")]) }).parse(input);
    const item = await loadItem(boardId, id);
    const status = await loadStatus(boardId, state.statusId);
    const area = state.areaId === undefined ? undefined : await loadArea(boardId, state.areaId).catch(() => null);
    await db.transaction(async (tx) => {
      await tx
        .update(items)
        .set({
          statusId: status.id,
          ...(state.title !== undefined && { title: state.title }),
          ...(state.description !== undefined && { description: state.description }),
          ...(state.type !== undefined && { type: state.type }),
          ...(area !== undefined && { areaId: area?.id ?? null }),
          ...(state.target !== undefined && { targetKind: state.target.kind, targetValue: state.target.value }),
          ...(state.visibility !== undefined && { visibility: state.visibility }),
          ...(state.shippedOn !== undefined && { shippedOn: state.shippedOn }),
          updatedAt: new Date(),
        })
        .where(and(eq(items.id, item.id), eq(items.boardId, boardId)));
      if (!item.archivedAt) await place(tx, boardId, item.id, status.id, state.index);
    });
    if (op) {
      // Nobody hears about a change that was undone.
      await cancelGroup(boardId, op);
      await erase(scope, id, op);
    }
    refresh(boardId);
    return { ok: true };
  });
}

/* ---------- archive, restore ---------- */

/** Takes an item off the roadmap. With `undo` (the op of a restore), it's that restore's Undo: no new history line. */
export async function archiveItem(boardId: string, input: { id: string; undo?: string }): Promise<ActionResult<{ op: string; index: number }>> {
  return action(async () => ops.archiveItem(await forBoard("editor", boardId), input));
}

/** Brings an archived item back (to `index` in its status, else the top). With `undo`, it's an archive's Undo. */
export async function unarchiveItem(boardId: string, input: { id: string; index?: number; undo?: string }): Promise<ActionResult<{ op: string }>> {
  return action(async () => {
    const scope = await forBoard("editor", boardId);
    const { id, index, undo } = z.object({ id: uuid, index: z.number().int().min(0).optional(), undo: opId.optional() }).parse(input);
    const item = await loadItem(boardId, id);
    await db.transaction(async (tx) => {
      await tx.update(items).set({ archivedAt: null }).where(and(eq(items.id, id), eq(items.boardId, boardId)));
      await place(tx, boardId, id, item.statusId, index ?? 0);
    });
    const op = randomUUID();
    if (undo) await erase(scope, id, undo);
    else await logActivity(scope, { itemId: id }, "restored", { op });
    refresh(boardId);
    return { ok: true, op };
  });
}

/* ---------- delete, with an Undo that brings everything back ---------- */

type Snapshot = {
  item: Omit<Item, "createdAt" | "updatedAt" | "archivedAt"> & { createdAt: string; updatedAt: string; archivedAt: string | null };
  index: number;
  votes: { id: string; visitorId: string; confirmed: boolean; createdAt: string }[];
  requests: string[];
  posts: string[];
  history: { id: string; actorId: string | null; kind: string; data: Record<string, unknown>; createdAt: string }[];
};

/** How long a deleted item can still be brought back. */
const KEEP_MS = 24 * 60 * 60 * 1000;

export async function deleteItem(boardId: string, input: { id: string }): Promise<ActionResult<{ snapshot: string }>> {
  return action(async () => {
    const scope = await forBoard("editor", boardId);
    const { id } = z.object({ id: uuid }).parse(input);
    const item = await loadItem(boardId, id);
    const [index, voteRows, requestRows, postRows, historyRows] = await Promise.all([
      item.archivedAt ? Promise.resolve(0) : indexOf(boardId, item),
      db.select({ id: votes.id, visitorId: votes.visitorId, confirmed: votes.confirmed, createdAt: votes.createdAt }).from(votes).where(and(eq(votes.boardId, boardId), eq(votes.itemId, id))),
      db.select({ id: requests.id }).from(requests).where(and(eq(requests.boardId, boardId), eq(requests.itemId, id))),
      db.select({ id: postItems.postId }).from(postItems).where(eq(postItems.itemId, id)),
      db.select().from(activity).where(and(eq(activity.boardId, boardId), eq(activity.itemId, id))),
    ]);
    const snap: Snapshot = {
      item: { ...item, createdAt: item.createdAt.toISOString(), updatedAt: item.updatedAt.toISOString(), archivedAt: item.archivedAt?.toISOString() ?? null },
      index,
      votes: voteRows.map((v) => ({ ...v, createdAt: v.createdAt.toISOString() })),
      requests: requestRows.map((r) => r.id),
      posts: postRows.map((p) => p.id),
      history: historyRows.map((h) => ({ id: h.id, actorId: h.actorId, kind: h.kind, data: h.data, createdAt: h.createdAt.toISOString() })),
    };
    const [row] = await db.transaction(async (tx) => {
      await tx
        .delete(activity)
        .where(and(eq(activity.boardId, boardId), eq(activity.kind, "item.deleted"), isNull(activity.itemId), lt(activity.createdAt, new Date(Date.now() - KEEP_MS))));
      await tx.delete(items).where(and(eq(items.id, id), eq(items.boardId, boardId)));
      return tx
        .insert(activity)
        .values({ boardId, actorId: scope.user.id, kind: "item.deleted", data: { title: item.title, snapshot: snap } })
        .returning({ id: activity.id });
    });
    refresh(boardId);
    return { ok: true, snapshot: row.id };
  });
}

export async function undeleteItem(boardId: string, input: { snapshot: string }): Promise<ActionResult<{ id: string }>> {
  return action(async () => {
    await forBoard("editor", boardId);
    const { snapshot } = z.object({ snapshot: uuid }).parse(input);
    const row = await db.query.activity.findFirst({
      where: and(eq(activity.id, snapshot), eq(activity.boardId, boardId), eq(activity.kind, "item.deleted"), isNull(activity.itemId)),
    });
    if (!row) throw new AdminError("It’s too late to bring that item back.");
    const snap = (row.data as { snapshot: Snapshot }).snapshot;
    const it = snap.item;

    await db.transaction(async (tx) => {
      // The board may have changed meanwhile: a removed area, voters or posts that are gone, a teammate who left.
      const status = await tx.query.statuses.findFirst({ where: and(eq(statuses.boardId, boardId), eq(statuses.id, it.statusId)) });
      const fallback = status ?? (await tx.query.statuses.findFirst({ where: eq(statuses.boardId, boardId) }));
      if (!fallback) throw new AdminError("This board has no statuses to put the item back in.");
      const area = it.areaId ? await tx.query.areas.findFirst({ where: and(eq(areas.boardId, boardId), eq(areas.id, it.areaId)) }) : null;
      await tx.insert(items).values({
        ...it,
        statusId: fallback.id,
        areaId: area?.id ?? null,
        createdAt: new Date(it.createdAt),
        updatedAt: new Date(it.updatedAt),
        archivedAt: it.archivedAt ? new Date(it.archivedAt) : null,
      });
      const visitorIds = snap.votes.length
        ? new Set((await tx.select({ id: visitors.id }).from(visitors).where(and(eq(visitors.boardId, boardId), inArray(visitors.id, snap.votes.map((v) => v.visitorId))))).map((v) => v.id))
        : new Set<string>();
      const keep = snap.votes.filter((v) => visitorIds.has(v.visitorId));
      for (let k = 0; k < keep.length; k += 1000)
        await tx
          .insert(votes)
          .values(keep.slice(k, k + 1000).map((v) => ({ ...v, boardId, itemId: it.id, createdAt: new Date(v.createdAt) })))
          .onConflictDoNothing();
      if (snap.requests.length)
        await tx.update(requests).set({ itemId: it.id }).where(and(eq(requests.boardId, boardId), inArray(requests.id, snap.requests), isNull(requests.itemId)));
      if (snap.posts.length) {
        const live = await tx.select({ id: posts.id }).from(posts).where(and(eq(posts.boardId, boardId), inArray(posts.id, snap.posts)));
        if (live.length) await tx.insert(postItems).values(live.map((p) => ({ postId: p.id, itemId: it.id }))).onConflictDoNothing();
      }
      if (snap.history.length) {
        const actors = new Set(
          (await tx.select({ id: users.id }).from(users).where(inArray(users.id, snap.history.map((h) => h.actorId).filter((a): a is string => !!a)))).map((u) => u.id),
        );
        await tx.insert(activity).values(
          snap.history.map((h) => ({ ...h, boardId, itemId: it.id, actorId: h.actorId && actors.has(h.actorId) ? h.actorId : null, createdAt: new Date(h.createdAt) })),
        );
      }
      if (!it.archivedAt) await place(tx, boardId, it.id, fallback.id, snap.index);
      await tx.delete(activity).where(eq(activity.id, row.id));
    });
    refresh(boardId);
    return { ok: true, id: it.id };
  });
}

/* ---------- areas, made inline in the editor ---------- */

const areaKey = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

/** A new area, straight away (the editor picks it; saving the item assigns it). Logged on the item being edited. */
export async function createArea(boardId: string, input: { name: string; itemId: string }): Promise<ActionResult<{ area: { id: string; name: string }; op: string }>> {
  return action<{ area: { id: string; name: string }; op: string }>(async () => {
    const scope = await forBoard("editor", boardId);
    const data = z
      .object({
        name: z
          .string()
          .transform((s) => s.replace(/\s+/g, " ").trim())
          .pipe(z.string().min(1, "Type a name for the area first.").max(32, "Keep area names under 32 characters.")),
        itemId: uuid,
      })
      .parse(input);
    await loadItem(boardId, data.itemId);
    const existing = await db.select({ name: areas.name }).from(areas).where(eq(areas.boardId, boardId));
    const dup = existing.find((a) => areaKey(a.name) === areaKey(data.name));
    if (dup) return { ok: false, error: `There’s already an area called “${dup.name}”. Pick it from the list.`, field: "name" };
    const [{ max }] = await db.select({ max: sql<number>`coalesce(max(${areas.position}), -1)::int` }).from(areas).where(eq(areas.boardId, boardId));
    const [area] = await db.insert(areas).values({ boardId, name: data.name, position: max + 1 }).returning({ id: areas.id, name: areas.name });
    const op = randomUUID();
    await logActivity(scope, { itemId: data.itemId }, "area.created", { op, name: area.name });
    refresh(boardId);
    return { ok: true, area, op };
  });
}

/** Undo for a new area: it goes again, along with its history line. Items that already use it lose it. */
export async function removeNewArea(boardId: string, input: { id: string; itemId: string; op: string }): Promise<ActionResult> {
  return action(async () => {
    const scope = await forBoard("editor", boardId);
    const { id, itemId, op } = z.object({ id: uuid, itemId: uuid, op: opId }).parse(input);
    await db.delete(areas).where(and(eq(areas.boardId, scope.board.id), eq(areas.id, id)));
    await erase(scope, itemId, op);
    refresh(scope.board.id);
    return { ok: true };
  });
}
