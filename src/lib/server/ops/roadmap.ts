import "server-only";
import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { isMonth, isQuarter, mailKind, placeAt, targetLabel, type Target } from "@/components/admin/roadmap/model";
import { isoDay } from "@/lib/format";
import { AdminError, logActivity, refreshFor, signer, type ActionResult, type Actor } from "../admin";
import { columnIds, voterCount } from "../admin-roadmap";
import { notifyItemMoved } from "../notify";

/**
 * Roadmap changes shared by the admin's server actions (src/app/admin/roadmap/actions.ts) and the agents' MCP tools
 * (src/lib/server/mcp). Each one takes the `Actor` making it (already checked by the caller), validates its input
 * with zod, scopes every query to the actor's board, logs to the item's history and refreshes the board. Errors are
 * thrown as `AdminError` (a sentence to show) or zod issues; `action()` turns both into `{ ok: false }`.
 *
 * History lines carry `data.op`, one id per change, which the admin's Undo uses to take a change back.
 */

const { items, statuses, areas, activity } = schema;

export const uuid = z.uuid("That item isn’t on this board.");
export const title = z
  .string()
  .transform((s) => s.replace(/\s+/g, " ").trim())
  .pipe(z.string().min(2, "Give it a title first.").max(90, "Keep the title under 90 characters."));
const description = z.string().max(20000, "The description is too long.").transform((s) => s.trim());
export const day = z.iso.date("Pick a date.");
export const target = z
  .object({ kind: z.enum(["none", "soon", "month", "quarter"]), value: z.string().nullable() })
  .refine((t) => (t.kind === "month" ? isMonth(t.value) : t.kind === "quarter" ? isQuarter(t.value) : true), "Pick a month or a quarter.")
  .transform((t): Target => ({ kind: t.kind, value: t.kind === "month" || t.kind === "quarter" ? t.value : null }));
export const opId = z.uuid();

/** Where an item was and what it looked like before a change: what Undo puts back. */
export const itemState = z.object({
  statusId: z.uuid(),
  index: z.number().int().min(0),
  title: title.optional(),
  description: z.string().max(20000).optional(),
  type: z.enum(["feature", "bug"]).optional(),
  areaId: z.uuid().nullable().optional(),
  target: target.optional(),
  visibility: z.enum(["public", "team"]).optional(),
  shippedOn: day.nullable().optional(),
});
export type ItemState = z.input<typeof itemState>;

export type Item = typeof items.$inferSelect;
export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export async function loadItem(boardId: string, id: string): Promise<Item> {
  const row = await db.query.items.findFirst({ where: and(eq(items.boardId, boardId), eq(items.id, id)) });
  if (!row) throw new AdminError("That item is gone. Someone may have deleted it.");
  return row;
}

export async function loadStatus(boardId: string, id: string) {
  const row = await db.query.statuses.findFirst({ where: and(eq(statuses.boardId, boardId), eq(statuses.id, id)) });
  if (!row) throw new AdminError("That status isn’t on this board any more.");
  return row;
}

export async function loadArea(boardId: string, id: string | null | undefined) {
  if (!id) return null;
  const row = await db.query.areas.findFirst({ where: and(eq(areas.boardId, boardId), eq(areas.id, id)) });
  if (!row) throw new AdminError("That area was removed. Pick another one.");
  return row;
}

/** Puts an item at `index` in a status and renumbers that status's column. */
export async function place(tx: Tx, boardId: string, itemId: string, statusId: string, index: number) {
  const order = placeAt(await columnIds(boardId, statusId, tx), itemId, index);
  await Promise.all(order.map((id, k) => tx.update(items).set({ position: k }).where(and(eq(items.id, id), eq(items.boardId, boardId)))));
}

export async function indexOf(boardId: string, item: Item) {
  return Math.max(0, (await columnIds(boardId, item.statusId)).indexOf(item.id));
}

export const stateOf = (item: Item, index: number): ItemState => ({
  statusId: item.statusId,
  index,
  title: item.title,
  description: item.description,
  type: item.type,
  areaId: item.areaId,
  target: { kind: item.targetKind, value: item.targetValue },
  visibility: item.visibility,
  shippedOn: item.shippedOn,
});

const targetOf = (i: Pick<Item, "targetKind" | "targetValue">): Target => ({ kind: i.targetKind, value: i.targetValue });
const sameT = (a: Target, b: Target) => a.kind === b.kind && a.value === b.value;
const today = () => isoDay(new Date());

/** Removes one change's history lines (only the signed-in person's own, on this item). The admin's Undo. */
export async function erase(actor: Actor, itemId: string, op: string) {
  if (!actor.user.id) return;
  await db
    .delete(activity)
    .where(and(eq(activity.boardId, actor.board.id), eq(activity.itemId, itemId), eq(activity.actorId, actor.user.id), sql`${activity.data}->>'op' = ${op}`));
}

/**
 * The history line for a status change, with who hears about it. With "Email voters" on, "It's on the roadmap" or
 * "Your idea shipped" is queued for its voters under the change's `op`, held back for the Undo window: Undo
 * (`restoreItem`) cancels them. `told` is how many emails were queued (people who unsubscribed, or already heard,
 * are skipped).
 */
async function logMove(actor: Actor, op: string, item: Item, from: typeof statuses.$inferSelect, to: typeof statuses.$inferSelect, notify: boolean) {
  const mail = mailKind(from.kind, to.kind);
  const voters = mail ? await voterCount(actor.board.id, item.id) : 0;
  const send = !!mail && notify && voters > 0;
  const told = send ? await notifyItemMoved(actor.board, { itemId: item.id, mail, group: op, by: signer(actor) }) : 0;
  await logActivity(actor, { itemId: item.id }, "moved", {
    op,
    from: from.id,
    to: to.id,
    fromLabel: from.label,
    toLabel: to.label,
    toKind: to.kind,
    ...(mail && voters > 0 ? { mail, notify: send, voters, told } : {}),
  });
  // The snackbar says how many get an email: the ones queued (not who unsubscribed or already heard).
  return { mail, voters: send ? told : voters, send: send && told > 0 };
}

/* ---------- create ---------- */

const createInput = z.object({
  title,
  statusId: uuid,
  type: z.enum(["feature", "bug"]),
  description: description.optional(),
  areaId: z.uuid("That area isn’t on this board.").nullish(),
  target: target.optional(),
  visibility: z.enum(["public", "team"]).optional(),
});

/** A new item at the end of a status. Made straight in a done status, it ships today (nobody is emailed: no voters yet). */
export async function createItem(actor: Actor, input: z.input<typeof createInput>): Promise<ActionResult<{ id: string }>> {
  const boardId = actor.board.id;
  const data = createInput.parse(input);
  const [status, area] = await Promise.all([loadStatus(boardId, data.statusId), loadArea(boardId, data.areaId)]);
  const end = (await columnIds(boardId, status.id)).length;
  const [row] = await db
    .insert(items)
    .values({
      boardId,
      statusId: status.id,
      title: data.title,
      type: data.type,
      description: data.description ?? "",
      areaId: area?.id ?? null,
      targetKind: data.target?.kind ?? "none",
      targetValue: data.target?.value ?? null,
      visibility: data.visibility ?? "public",
      position: end,
      shippedOn: status.kind === "done" ? today() : null,
    })
    .returning({ id: items.id });
  await logActivity(actor, { itemId: row.id }, "created", { op: randomUUID(), to: status.id, toLabel: status.label });
  refreshFor(actor);
  return { ok: true, id: row.id };
}

/* ---------- moving: drag and drop, the status menu, the timeline ---------- */

export type ChangeData = { op: string; before: ItemState; mail: "shipped" | "planned" | null; voters: number; sent: boolean };
export type ChangeResult = ActionResult<ChangeData>;

const moveInput = z.object({
  id: uuid,
  statusId: uuid,
  index: z.number().int().min(0).nullish(),
  target: target.optional(),
  shippedOn: day.nullish(),
  notify: z.boolean().default(true),
});
export type MoveInput = z.input<typeof moveInput>;

/**
 * Moves an item to a status (at `index`, or the top when it changes status; null keeps its place), optionally with a
 * new target (timeline drops) and a ship date (the move-to-shipped dialog). `notify` is the "Email voters this time"
 * switch.
 */
export async function moveItem(actor: Actor, input: MoveInput): Promise<ChangeResult> {
  const boardId = actor.board.id;
  const data = moveInput.parse(input);
  const item = await loadItem(boardId, data.id);
  const [from, to] = await Promise.all([loadStatus(boardId, item.statusId), loadStatus(boardId, data.statusId)]);
  const before = stateOf(item, await indexOf(boardId, item));
  const moved = from.id !== to.id;
  const newTarget = data.target && !sameT(data.target, targetOf(item)) ? data.target : null;
  const index = data.index ?? (moved ? 0 : before.index);
  if (!moved && !newTarget && index === before.index) return { ok: true, op: "", before, mail: null, voters: 0, sent: false };

  const shippedOn = to.kind === "done" ? (from.kind === "done" ? (data.shippedOn ?? item.shippedOn) : (data.shippedOn ?? item.shippedOn ?? today())) : null;
  await db.transaction(async (tx) => {
    await tx
      .update(items)
      .set({
        statusId: to.id,
        shippedOn,
        ...(newTarget ? { targetKind: newTarget.kind, targetValue: newTarget.value } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(items.id, item.id), eq(items.boardId, boardId)));
    await place(tx, boardId, item.id, to.id, index);
  });

  const op = randomUUID();
  let loop = { mail: null as "shipped" | "planned" | null, voters: 0, send: false };
  if (moved) loop = await logMove(actor, op, item, from, to, data.notify);
  else if (!newTarget) await logActivity(actor, { itemId: item.id }, "reordered", { op, status: to.id, statusLabel: to.label, from: before.index, to: index });
  if (newTarget) await logActivity(actor, { itemId: item.id }, "target", { op, kind: newTarget.kind, value: newTarget.value, label: targetLabel(newTarget) });
  refreshFor(actor);
  return { ok: true, op, before, mail: loop.mail, voters: loop.voters, sent: loop.send };
}

/* ---------- the item editor ---------- */

const saveInput = z.object({
  id: uuid,
  title,
  description,
  type: z.enum(["feature", "bug"]),
  statusId: uuid,
  areaId: z.uuid().nullable(),
  target,
  visibility: z.enum(["public", "team"]),
  shippedOn: day.nullable(),
  notify: z.boolean(),
});
export type SaveInput = z.input<typeof saveInput>;

/** The item editor's Save: every field at once. A status change emails voters like a move does (with `notify`). */
export async function saveItem(actor: Actor, input: SaveInput): Promise<ChangeResult> {
  const boardId = actor.board.id;
  const data = saveInput.parse(input);
  const item = await loadItem(boardId, data.id);
  const [from, to, area] = await Promise.all([loadStatus(boardId, item.statusId), loadStatus(boardId, data.statusId), loadArea(boardId, data.areaId)]);
  const before = stateOf(item, await indexOf(boardId, item));
  const moved = from.id !== to.id;
  const shippedOn = to.kind === "done" ? (data.shippedOn ?? item.shippedOn ?? today()) : null;

  await db.transaction(async (tx) => {
    await tx
      .update(items)
      .set({
        title: data.title,
        description: data.description,
        type: data.type,
        statusId: to.id,
        areaId: area?.id ?? null,
        targetKind: data.target.kind,
        targetValue: data.target.value,
        visibility: data.visibility,
        shippedOn,
        updatedAt: new Date(),
      })
      .where(and(eq(items.id, item.id), eq(items.boardId, boardId)));
    if (moved) await place(tx, boardId, item.id, to.id, 0);
  });

  const op = randomUUID();
  const on = { itemId: item.id };
  let loop = { mail: null as "shipped" | "planned" | null, voters: 0, send: false };
  if (moved) loop = await logMove(actor, op, item, from, to, data.notify);
  if (data.title !== item.title) await logActivity(actor, on, "renamed", { op, from: item.title, to: data.title });
  if (data.description !== item.description) await logActivity(actor, on, "described", { op });
  if (data.type !== item.type) await logActivity(actor, on, "type", { op, to: data.type });
  if (!sameT(data.target, targetOf(item))) await logActivity(actor, on, "target", { op, kind: data.target.kind, value: data.target.value, label: targetLabel(data.target) });
  if ((area?.id ?? null) !== item.areaId) await logActivity(actor, on, "area", { op, to: area?.id ?? null, label: area?.name ?? null });
  if (data.visibility !== item.visibility) await logActivity(actor, on, "visibility", { op, to: data.visibility });
  if (!moved && to.kind === "done" && shippedOn !== item.shippedOn) await logActivity(actor, on, "shipdate", { op, to: shippedOn });
  refreshFor(actor);
  return { ok: true, op, before, mail: loop.mail, voters: loop.voters, sent: loop.send };
}

/**
 * Changes some of an item's fields and keeps the rest (an agent's `update_item`): the editor's Save with the item's
 * current values filled in. The status stays: moving is `moveItem`, so nobody is emailed from here.
 */
export async function updateItem(
  actor: Actor,
  input: { id: string } & Partial<Pick<SaveInput, "title" | "description" | "type" | "areaId" | "target" | "visibility">>,
): Promise<ChangeResult> {
  const item = await loadItem(actor.board.id, uuid.parse(input.id));
  return saveItem(actor, {
    id: item.id,
    title: input.title ?? item.title,
    description: input.description ?? item.description,
    type: input.type ?? item.type,
    statusId: item.statusId,
    areaId: input.areaId === undefined ? item.areaId : input.areaId,
    target: input.target ?? targetOf(item),
    visibility: input.visibility ?? item.visibility,
    shippedOn: item.shippedOn,
    notify: false,
  });
}

/* ---------- archive ---------- */

/** Takes an item off the roadmap. With `undo` (the op of a restore), it's that restore's Undo: no new history line. */
export async function archiveItem(actor: Actor, input: { id: string; undo?: string }): Promise<ActionResult<{ op: string; index: number }>> {
  const boardId = actor.board.id;
  const { id, undo } = z.object({ id: uuid, undo: opId.optional() }).parse(input);
  const item = await loadItem(boardId, id);
  if (item.archivedAt && !undo) throw new AdminError("That item is already archived.");
  const index = await indexOf(boardId, item);
  await db.update(items).set({ archivedAt: new Date() }).where(and(eq(items.id, id), eq(items.boardId, boardId)));
  const op = randomUUID();
  if (undo) await erase(actor, id, undo);
  else await logActivity(actor, { itemId: id }, "archived", { op });
  refreshFor(actor);
  return { ok: true, op, index };
}
