"use server";

import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { action, AdminError, forBoard, logActivity, refresh, type ActionResult } from "@/lib/server/admin";
import * as ops from "@/lib/server/ops/requests";
import { columns, fields, inChunks, load, UNDOABLE, type Effects, type Fields } from "@/lib/server/ops/requests";
import { cancelGroup } from "@/lib/server/outbox";

/**
 * Triage decisions on /admin/requests (prototypes/30-admin-triage.html). Editors and up can make them. The
 * decisions themselves live in src/lib/server/ops/requests.ts, shared with the agents' MCP tools; these check the
 * session and the board with `forBoard`, then call them. Undo is the admin's alone.
 */

const { requests, items, votes, boards } = schema;

type Decision = ActionResult<{ undo: string }>;

/** Approve (a pending request goes public as New), Under review, or Back to New. */
export async function moveRequest(boardId: string, input: { id: string; to: "approve" | "review" | "reopen" }): Promise<Decision> {
  return action(async () => ops.moveRequest(await forBoard("editor", boardId), input));
}

/**
 * Accept: link the request to a roadmap item, or make a new item from it. Its voters are copied onto the item (so
 * the item's count includes them, and they hear when it ships); the request keeps its own votes.
 */
export async function acceptRequest(boardId: string, input: ops.AcceptRequestInput): Promise<ActionResult<{ undo: string; itemId: string }>> {
  return action(async () => ops.acceptRequest(await forBoard("editor", boardId), input));
}

/** Merge into another request: the votes move there, and this one is marked merged and leaves the public page. */
export async function mergeRequest(boardId: string, input: { id: string; targetId: string }): Promise<Decision> {
  return action(async () => ops.mergeRequest(await forBoard("editor", boardId), input));
}

/** Decline with a short reason (from a template, edited or not). It shows under the request on the public page. */
export async function declineRequest(boardId: string, input: { id: string; reason: string; template?: string | null }): Promise<Decision> {
  return action(async () => ops.declineRequest(await forBoard("editor", boardId), input));
}

/** Edit the title, description and type, and the team's public reply (empty removes it). */
export async function editRequest(boardId: string, input: { id: string; title: string; description: string; type: "feature" | "bug"; reply: string }): Promise<Decision> {
  return action(async () => ops.editRequest(await forBoard("editor", boardId), input));
}

/** Delete for good, whatever its status: its votes and history go, unsent emails about it stop, nobody is told. No Undo. */
export async function deleteRequest(boardId: string, input: { id: string }): Promise<ActionResult<{ title: string; votes: number; duplicates: number }>> {
  return action(async () => ops.deleteRequest(await forBoard("editor", boardId), input));
}

/* ---------------- undo ---------------- */

/** Reverses a decision exactly, from what its activity line recorded. Only while nothing else changed the request. */
export async function undoDecision(boardId: string, key: string): Promise<ActionResult<{ id: string }>> {
  return action(async () => {
    const scope = await forBoard("editor", boardId);
    const k = z.uuid({ message: "There’s nothing to undo." }).parse(key);
    const [log] = await db
      .select()
      .from(schema.activity)
      .where(and(eq(schema.activity.boardId, boardId), sql`${schema.activity.data}->>'key' = ${k}`));
    if (!log || !log.requestId || !UNDOABLE.includes(log.kind)) throw new AdminError("There’s nothing to undo.");
    const data = log.data as { before: Fields; after: Fields; effects: Effects; undone?: boolean };
    if (data.undone) throw new AdminError("That’s already undone.");
    const requestId = log.requestId;

    await db.transaction(async (tx) => {
      const r = await load(tx, boardId, requestId);
      const now = fields(r);
      if (now.status !== data.after.status || now.title !== data.after.title || now.reply !== data.after.reply)
        throw new AdminError("It changed since, so it can’t be undone. Reload to see the latest.");
      // A merge's votes went to the request it joined. Once that's deleted (or the merge now points past it), they're
      // gone, and undoing would bring the request back without them.
      if (log.kind === ops.KINDS.merge && data.after.mergedIntoId) {
        const [into] =
          now.mergedIntoId === data.after.mergedIntoId
            ? await tx
                .select({ id: requests.id })
                .from(requests)
                .where(and(eq(requests.boardId, boardId), eq(requests.id, data.after.mergedIntoId)))
                .for("key share")
            : [];
        if (!into) throw new AdminError("The request it was merged into was deleted, so this merge can’t be undone.");
      }
      const fx = data.effects ?? {};

      if (fx.addedItemVotes?.length && !fx.createdItemId)
        await inChunks(fx.addedItemVotes, (part) => tx.delete(votes).where(and(eq(votes.boardId, boardId), inArray(votes.id, part))));
      if (fx.movedVotes?.length && data.after.mergedIntoId) {
        const target = data.after.mergedIntoId;
        await inChunks(fx.movedVotes, (part) =>
          tx
            .update(votes)
            .set({ requestId })
            .where(and(eq(votes.boardId, boardId), eq(votes.requestId, target), inArray(votes.id, part))),
        );
      }
      if (fx.droppedVotes?.length)
        await inChunks(fx.droppedVotes, (part) =>
          tx
            .insert(votes)
            .values(part.map((v) => ({ id: v.id, boardId, visitorId: v.visitorId, requestId, confirmed: v.confirmed, createdAt: new Date(v.createdAt) })))
            .onConflictDoNothing(),
        );
      if (fx.confirmedVotes?.length)
        await inChunks(fx.confirmedVotes, (part) => tx.update(votes).set({ confirmed: false }).where(and(eq(votes.boardId, boardId), inArray(votes.id, part))));

      // Restore the request first: the item it pointed to may be about to go.
      await tx.update(requests).set(columns(data.before)).where(eq(requests.id, requestId));
      if (fx.createdItemId) await tx.delete(items).where(and(eq(items.id, fx.createdItemId), eq(items.boardId, boardId)));

      await tx
        .update(schema.activity)
        .set({ data: sql`${schema.activity.data} || '{"undone": true}'::jsonb` })
        .where(eq(schema.activity.id, log.id));
    });
    // The emails the decision queued wait a minute, so they haven't gone yet: stop them.
    const stopped = await cancelGroup(boardId, k);
    await logActivity(scope, { requestId }, "request.undone", { of: log.kind, key: k, stopped });
    refresh(boardId);
    return { ok: true, id: requestId };
  });
}

/* ---------------- decline templates ---------------- */

const Templates = z
  .array(
    z.object({
      name: z.string().trim().min(1, "Give every template a name.").max(60, "Keep template names under 60 characters."),
      body: z.string().trim().max(2000, "Keep templates under 2,000 characters."),
    }),
  )
  .max(20, "That’s a lot of templates. Keep it to 20.");

/** Saves the board's decline templates (Settings shows the same list). Only that key changes. */
export async function saveDeclineTemplates(boardId: string, input: { name: string; body: string }[]): Promise<ActionResult> {
  return action(async () => {
    const scope = await forBoard("editor", boardId);
    const list = Templates.parse(input);
    const json = JSON.stringify(list);
    await db
      .update(boards)
      .set({
        settings: sql`${boards.settings} || jsonb_build_object('requests', coalesce(${boards.settings}->'requests', '{}'::jsonb) || jsonb_build_object('declineTemplates', ${json}::jsonb))`,
      })
      .where(eq(boards.id, scope.board.id));
    refresh(scope.board.id);
    return { ok: true };
  });
}
