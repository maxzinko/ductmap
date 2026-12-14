import "server-only";
import { randomUUID } from "node:crypto";
import { and, count, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { AdminError, logActivity, refreshFor, signer, type ActionResult, type Actor } from "../admin";
import { notifyAccepted, notifyDeclined, notifyMerged, notifyReply, notifyReview } from "../notify";
import { cancelAbout } from "../outbox";

/**
 * Triage decisions shared by the admin's server actions (src/app/admin/requests/actions.ts) and the agents' MCP
 * tools (src/lib/server/mcp). Each takes the `Actor` making it, already checked by the caller.
 *
 * Each decision logs an activity line whose `data` holds what it changed: the request's fields before and after,
 * plus anything else it touched (the item it created, the votes it copied or moved). That record is what makes
 * the admin's Undo exact: `undoDecision(key)` reads it back and reverses the change. Every decision returns that key.
 *
 * Decisions that tell people (prototype 30) queue their emails under the same key, a minute out, so Undo cancels
 * them too: accept with "Also email them today" (its voters: "It's on the roadmap"), Under review (voters and
 * author), decline (the author, with the reason), merge (the duplicate's author and the voters who moved over) and
 * a new reply (voters and author). Who gets what is decided in src/lib/server/notify.ts.
 *
 * Delete is the one change without an Undo: the request goes for good, and nobody is told.
 */

const { requests, items, statuses, votes } = schema;

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type Request = typeof requests.$inferSelect;
type Decision = ActionResult<{ undo: string }>;

export const Id = z.uuid({ message: "That request is gone. Reload the page." });
const Title = z.string().trim().min(3, "Give it a title of at least 3 characters.").max(120, "Keep the title under 120 characters.");
const Reply = z.string().trim().max(2000, "Keep the reply under 2,000 characters.");
const Type = z.enum(["feature", "bug"]);

/** The request fields a decision can change, as stored in the activity line (dates as ISO strings). */
export type Fields = Pick<Request, "status" | "itemId" | "mergedIntoId" | "declineReason" | "reply" | "replyById" | "title" | "description" | "type"> & {
  replyAt: string | null;
};
export const fields = (r: Request): Fields => ({
  status: r.status,
  itemId: r.itemId,
  mergedIntoId: r.mergedIntoId,
  declineReason: r.declineReason,
  reply: r.reply,
  replyById: r.replyById,
  replyAt: r.replyAt?.toISOString() ?? null,
  title: r.title,
  description: r.description,
  type: r.type,
});
export const columns = (f: Fields) => ({ ...f, replyAt: f.replyAt ? new Date(f.replyAt) : null });

/** What a decision touched besides the request itself, so Undo can put it back. */
export type Effects = {
  /** Accept, "create": the roadmap item made from the request. */
  createdItemId?: string;
  /** Accept: votes copied onto the roadmap item (voters who hadn't voted for it yet). */
  addedItemVotes?: string[];
  /** Merge: votes moved to the target request. */
  movedVotes?: string[];
  /** Merge: votes removed because the voter had voted for the target too (they keep that one). */
  droppedVotes?: { id: string; visitorId: string; confirmed: boolean; createdAt: string }[];
  /** Merge: target votes confirmed because the voter's vote on the merged request was. */
  confirmedVotes?: string[];
};

export const KINDS = {
  approve: "request.approved",
  review: "request.review",
  reopen: "request.reopened",
  accept: "request.accepted",
  merge: "request.merged",
  decline: "request.declined",
  edit: "request.edited",
} as const;
export const UNDOABLE = Object.values(KINDS) as string[];

export async function load(tx: Tx | typeof db, boardId: string, id: string): Promise<Request> {
  const [r] = await tx
    .select()
    .from(requests)
    .where(and(eq(requests.id, id), eq(requests.boardId, boardId)))
    .for("update");
  if (!r) throw new AdminError("That request is gone. Reload the page.");
  return r;
}

function mustBe(r: Request, allowed: Request["status"][]) {
  if (!allowed.includes(r.status)) throw new AdminError("Someone already decided on this one. Reload to see what changed.");
}

/** Large `in (...)` lists, a few thousand at a time. */
export async function inChunks<T>(list: T[], fn: (part: T[]) => Promise<unknown>) {
  for (let i = 0; i < list.length; i += 4000) await fn(list.slice(i, i + 4000));
}

type Decided = { key: string; effects: Effects };

/**
 * Runs a change in a transaction, queues its emails (`tell` returns how many), then logs it with its before/after
 * and how many people were told, and returns the Undo key (the emails' group).
 */
async function decide(
  actor: Actor,
  id: string,
  kind: (typeof KINDS)[keyof typeof KINDS],
  change: (tx: Tx, r: Request) => Promise<{ set: Partial<Fields>; effects?: Effects; data?: Record<string, unknown> }>,
  tell?: (d: Decided) => Promise<number>,
): Promise<{ ok: true; undo: string }> {
  const boardId = actor.board.id;
  const result = await db.transaction(async (tx) => {
    const r = await load(tx, boardId, id);
    const { set, effects = {}, data = {} } = await change(tx, r);
    const [after] = await tx
      .update(requests)
      .set(columns({ ...fields(r), ...set }))
      .where(and(eq(requests.id, r.id), eq(requests.boardId, boardId)))
      .returning();
    return { before: fields(r), after: fields(after), effects, data };
  });
  const key = randomUUID();
  let told: number | undefined;
  if (tell) {
    try {
      told = await tell({ key, effects: result.effects });
    } catch (error) {
      // The decision stands (and can still be undone); only its emails failed.
      console.error("[ductmap] Couldn't queue the emails for a triage decision:", error);
      told = 0;
    }
  }
  const sent = told === undefined ? {} : { told };
  await logActivity(actor, { requestId: id }, kind, { key, ...result.data, ...sent, before: result.before, after: result.after, effects: result.effects });
  refreshFor(actor);
  return { ok: true, undo: key };
}

/** Copies a request's votes onto a roadmap item, skipping voters who already voted for it. Returns the new vote ids. */
async function copyVotes(tx: Tx, boardId: string, requestId: string, itemId: string): Promise<string[]> {
  const src = await tx
    .select({ visitorId: votes.visitorId, confirmed: votes.confirmed })
    .from(votes)
    .where(and(eq(votes.boardId, boardId), eq(votes.requestId, requestId)));
  const added: string[] = [];
  await inChunks(src, async (part) => {
    const rows = await tx
      .insert(votes)
      .values(part.map((v) => ({ boardId, visitorId: v.visitorId, itemId, confirmed: v.confirmed })))
      .onConflictDoNothing()
      .returning({ id: votes.id });
    added.push(...rows.map((r) => r.id));
  });
  return added;
}

/* ---------------- status-only decisions ---------------- */

const STATUS_MOVES = {
  approve: { from: ["pending"], to: "new" },
  review: { from: ["new", "pending"], to: "review" },
  reopen: { from: ["review", "declined"], to: "new" },
} as const;

/** Approve (a pending request goes public as New), Under review, or Back to New. */
export async function moveRequest(actor: Actor, input: { id: string; to: keyof typeof STATUS_MOVES }): Promise<Decision> {
  const { id, to } = z.object({ id: Id, to: z.enum(["approve", "review", "reopen"]) }).parse(input);
  const move = STATUS_MOVES[to];
  // Under review tells its voters and author the team is looking (once per request).
  const tell = to === "review" ? ({ key }: Decided) => notifyReview(actor.board, { requestId: id, group: key }) : undefined;
  return decide(
    actor,
    id,
    KINDS[to],
    async (_, r) => {
      mustBe(r, [...move.from]);
      // Back to New starts over: a decline reason no longer applies.
      return { set: { status: move.to, ...(to === "reopen" ? { declineReason: null } : {}) } };
    },
    tell,
  );
}

/* ---------------- accept ---------------- */

const AcceptInput = z.object({
  id: Id,
  reply: Reply.default(""),
  /** "Also email them today: It's on the roadmap." */
  notify: z.boolean(),
  target: z.discriminatedUnion("mode", [
    z.object({ mode: z.literal("link"), itemId: z.uuid({ message: "Pick the roadmap item it belongs to." }) }),
    z.object({ mode: z.literal("create"), title: Title, type: Type, statusId: z.uuid({ message: "Pick a status." }) }),
  ]),
});
export type AcceptRequestInput = z.input<typeof AcceptInput>;

/**
 * Accept: link the request to a roadmap item, or make a new item from it. Its voters are copied onto the item (so
 * the item's count includes them, and they hear when it ships); the request keeps its own votes.
 */
export async function acceptRequest(actor: Actor, input: AcceptRequestInput): Promise<ActionResult<{ undo: string; itemId: string }>> {
  const boardId = actor.board.id;
  const { id, reply, notify, target } = AcceptInput.parse(input);
  let itemId = "";
  // "It's on the roadmap" today when `notify` is on, with the reply as the team's note. Ship emails go out from
  // the roadmap when the item moves to a done status, to the item's voters (these included).
  const tell = notify
    ? ({ key }: Decided) => notifyAccepted(actor.board, { requestId: id, itemId, group: key, note: reply ? { text: reply, by: signer(actor) } : null })
    : undefined;
  const res = await decide(actor, id, KINDS.accept, async (tx, r) => {
    mustBe(r, ["new", "review"]);
    const effects: Effects = {};
    if (target.mode === "link") {
      const [item] = await tx
        .select({ id: items.id, kind: statuses.kind })
        .from(items)
        .innerJoin(statuses, eq(statuses.id, items.statusId))
        .where(and(eq(items.id, target.itemId), eq(items.boardId, boardId), sql`${items.archivedAt} is null`));
      if (!item) throw new AdminError("That roadmap item is gone. Pick another one.");
      if (item.kind === "done") throw new AdminError("That item already shipped. Pick one that’s still open, or create a new one.");
      itemId = item.id;
    } else {
      const [st] = await tx
        .select({ kind: statuses.kind })
        .from(statuses)
        .where(and(eq(statuses.id, target.statusId), eq(statuses.boardId, boardId)));
      if (!st) throw new AdminError("That status is gone. Pick another one.");
      if (st.kind === "done") throw new AdminError("A new item can’t start as shipped. Pick another status.");
      const [{ last }] = await tx
        .select({ last: sql<number>`coalesce(max(${items.position}), -1)::int` })
        .from(items)
        .where(and(eq(items.boardId, boardId), eq(items.statusId, target.statusId)));
      const [item] = await tx
        .insert(items)
        .values({ boardId, type: target.type, statusId: target.statusId, title: target.title, description: r.description, position: last + 1 })
        .returning({ id: items.id });
      itemId = effects.createdItemId = item.id;
    }
    effects.addedItemVotes = await copyVotes(tx, boardId, r.id, itemId);
    const replied = reply && reply !== r.reply ? { reply, replyById: actor.user.id, replyAt: new Date().toISOString() } : {};
    return {
      set: { status: "accepted", itemId, mergedIntoId: null, declineReason: null, ...replied },
      effects,
      // Voters always hear when it ships; `notify` is whether they also hear today that it's on the roadmap.
      data: { mode: target.mode, itemId, notify, voters: effects.addedItemVotes.length },
    };
  }, tell);
  return { ...res, itemId };
}

/* ---------------- merge ---------------- */

/**
 * Merge into another request: the votes move there (a visitor who voted for both keeps one vote), and this one is
 * marked merged and leaves the public page.
 */
export async function mergeRequest(actor: Actor, input: { id: string; targetId: string }): Promise<Decision> {
  const boardId = actor.board.id;
  const { id, targetId } = z.object({ id: Id, targetId: z.uuid({ message: "Pick the request it belongs to." }) }).parse(input);
  if (id === targetId) throw new AdminError("A request can’t be merged into itself.");
  const tell = ({ key, effects }: Decided) => notifyMerged(actor.board, { requestId: id, targetId, movedVotes: effects.movedVotes ?? [], group: key });
  return decide(actor, id, KINDS.merge, async (tx, r) => {
    mustBe(r, ["new", "review", "pending"]);
    const target = await load(tx, boardId, targetId);
    if (target.status !== "new" && target.status !== "review") throw new AdminError("Merge into a request that’s still open (New or Under review).");

    const [src, dst] = await Promise.all([
      tx.select().from(votes).where(and(eq(votes.boardId, boardId), eq(votes.requestId, r.id))),
      tx.select().from(votes).where(and(eq(votes.boardId, boardId), eq(votes.requestId, target.id))),
    ]);
    const there = new Map(dst.map((v) => [v.visitorId, v]));
    const effects: Required<Pick<Effects, "movedVotes" | "droppedVotes" | "confirmedVotes">> = { movedVotes: [], droppedVotes: [], confirmedVotes: [] };
    for (const v of src) {
      const t = there.get(v.visitorId);
      if (!t) effects.movedVotes.push(v.id);
      else {
        effects.droppedVotes.push({ id: v.id, visitorId: v.visitorId, confirmed: v.confirmed, createdAt: v.createdAt.toISOString() });
        if (v.confirmed && !t.confirmed) effects.confirmedVotes.push(t.id);
      }
    }
    await inChunks(effects.droppedVotes, (part) =>
      tx.delete(votes).where(
        and(
          eq(votes.boardId, boardId),
          inArray(
            votes.id,
            part.map((v) => v.id),
          ),
        ),
      ),
    );
    await inChunks(effects.movedVotes, (part) => tx.update(votes).set({ requestId: target.id }).where(and(eq(votes.boardId, boardId), inArray(votes.id, part))));
    await inChunks(effects.confirmedVotes, (part) => tx.update(votes).set({ confirmed: true }).where(and(eq(votes.boardId, boardId), inArray(votes.id, part))));
    return {
      set: { status: "merged", mergedIntoId: target.id, itemId: null },
      effects,
      data: { targetId: target.id, moved: effects.movedVotes.length, kept: effects.droppedVotes.length },
    };
  }, tell);
}

/* ---------------- decline ---------------- */

/** Decline with a short reason (from a template, edited or not). It shows under the request on the public page. */
export async function declineRequest(actor: Actor, input: { id: string; reason: string; template?: string | null }): Promise<Decision> {
  const { id, reason, template } = z
    .object({
      id: Id,
      reason: z.string().trim().min(1, "Write a short reason first.").max(2000, "Keep the reason under 2,000 characters."),
      template: z.string().max(120).nullish(),
    })
    .parse(input);
  // The author gets the reason by email; it also shows under the request on the public page.
  const tell = ({ key }: Decided) => notifyDeclined(actor.board, { requestId: id, reason, by: signer(actor), group: key });
  return decide(actor, id, KINDS.decline, async (_, r) => {
    mustBe(r, ["new", "review", "pending"]);
    return { set: { status: "declined", declineReason: reason, itemId: null, mergedIntoId: null }, data: { template: template ?? "Custom reason", notify: true } };
  }, tell);
}

/* ---------------- edit and reply ---------------- */

const EditInput = z.object({
  id: Id,
  title: Title.optional(),
  description: z.string().trim().max(5000, "Keep the description under 5,000 characters.").optional(),
  type: Type.optional(),
  reply: Reply.optional(),
});
export type EditRequestInput = z.input<typeof EditInput>;

/**
 * Edit the title, description and type, and the team's public reply (empty removes it). A field left out keeps its
 * value (an agent's reply sends only the reply).
 */
export async function editRequest(actor: Actor, input: EditRequestInput): Promise<Decision> {
  const { id, ...edit } = EditInput.parse(input);
  // A new reply emails the request's voters and its author, with Reply-To the teammate (an agent has no address).
  let newReply = false;
  let text = "";
  const by = { name: actor.key ? actor.board.name : actor.user.name, email: actor.user.email };
  const tell = async ({ key }: Decided) => (newReply ? notifyReply(actor.board, { requestId: id, text, by, group: key }) : 0);
  return decide(actor, id, KINDS.edit, async (_, r) => {
    const reply = edit.reply ?? r.reply ?? "";
    const replyChanged = reply !== (r.reply ?? "");
    newReply = replyChanged && !!reply;
    text = reply;
    const replied = !replyChanged
      ? {}
      : reply
        ? { reply, replyById: actor.user.id, replyAt: new Date().toISOString() }
        : { reply: null, replyById: null, replyAt: null };
    return {
      set: { title: edit.title ?? r.title, description: edit.description ?? r.description, type: edit.type ?? r.type, ...replied },
      data: { replied: newReply, notify: newReply },
    };
  }, tell);
}

/* ---------------- delete ---------------- */

/**
 * Deletes a request for good, whatever its status: a test post, spam, something that shouldn't stay up. Declining
 * isn't that (a declined request stays public as "Not for now"). Its votes and history go with it (their foreign
 * keys cascade), unsent emails about it are cancelled, and nobody is emailed. A roadmap item it was accepted onto
 * stays, with the votes copied there, and so do the "It's on the roadmap" emails about that item.
 *
 * Requests merged into it are hidden duplicates whose votes moved here. If it was merged into another request
 * itself, they now point there (where those votes went too); otherwise they go with it, down the chain.
 *
 * There's no Undo: its history goes with it, so the board's history keeps one line (no request), written in the same
 * transaction, saying who deleted which request and how many votes went. Not the title: deleting is often about
 * taking the words down.
 */
export async function deleteRequest(actor: Actor, input: { id: string }): Promise<ActionResult<{ title: string; votes: number; duplicates: number }>> {
  const boardId = actor.board.id;
  const { id } = z.object({ id: Id }).parse(input);
  const gone = await db.transaction(async (tx) => {
    // Locked first: a decision in flight on it finishes before it goes, and emails about it queue only while its row
    // can be locked (enqueueAboutRequests in notify.ts), so none slip in after the cancel below.
    const r = await load(tx, boardId, id);
    const [{ n }] = await tx
      .select({ n: count() })
      .from(votes)
      .where(and(eq(votes.boardId, boardId), eq(votes.requestId, r.id), eq(votes.confirmed, true)));

    const [into] =
      r.status === "merged" && r.mergedIntoId
        ? await tx
            .select({ id: requests.id })
            .from(requests)
            .where(and(eq(requests.id, r.mergedIntoId), eq(requests.boardId, boardId)))
            .for("key share")
        : [];
    let duplicates: string[] = [];
    let repointed = 0;
    if (into) {
      const moved = await tx
        .update(requests)
        .set({ mergedIntoId: into.id })
        .where(and(eq(requests.boardId, boardId), eq(requests.mergedIntoId, r.id)))
        .returning({ id: requests.id });
      repointed = moved.length;
    } else {
      // Everything merged into it, and into those, and so on.
      const chain = await tx.execute<{ id: string }>(sql`
        with recursive chain(id) as (
          select id from ${requests} where board_id = ${boardId} and merged_into_id = ${r.id}
          union
          select q.id from ${requests} q join chain c on q.merged_into_id = c.id where q.board_id = ${boardId}
        )
        select id from chain where id <> ${r.id}`);
      duplicates = [...chain].map((x) => x.id);
      await inChunks(duplicates, (part) => tx.delete(requests).where(and(eq(requests.boardId, boardId), inArray(requests.id, part))));
    }
    await tx.delete(requests).where(and(eq(requests.id, r.id), eq(requests.boardId, boardId)));
    const stopped = await cancelAbout(
      boardId,
      [r.id, ...duplicates].map((x) => `request:${x}`),
      { keep: "item:", tx },
    );
    await logActivity(
      actor,
      null,
      "request.deleted",
      { id: r.id, status: r.status, votes: n, stopped, duplicates: duplicates.length, ...(into ? { repointed, into: into.id } : {}) },
      tx,
    );
    return { title: r.title, votes: n, duplicates: duplicates.length };
  });
  refreshFor(actor);
  return { ok: true, ...gone };
}
