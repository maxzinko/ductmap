import "server-only";
import { and, desc, eq, inArray, isNull, min } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import type { PostArt } from "@/db/schema";
import { AdminError, logActivity, refreshFor, signer, type ActionResult, type Actor } from "../admin";
import { effective, subscriberCount, voterCount } from "../admin-changelog";
import { notifyPost, postGroup } from "../notify";
import { cancelGroup, UNDO_WINDOW } from "../outbox";

/**
 * Changelog changes shared by the admin's server actions (src/app/admin/changelog/actions.ts) and the agents' MCP
 * tools (src/lib/server/mcp): saving a draft, publishing or scheduling, and updating a live post. Each takes the
 * `Actor` making it, already checked by the caller, validates, scopes each query to the board, logs to the post's
 * history and refreshes the public page when what it shows may have changed.
 *
 * Publishing emails the post (src/lib/server/notify.ts): subscribers on "Every post" get it, voters of its linked
 * items hear their idea shipped, a minute after "Publish now" (so the admin's Undo can stop them) or at the
 * scheduled time. Those emails share the post's group: Undo, unpublishing, unscheduling and deleting cancel what
 * hasn't gone, and editing a post whose emails are still waiting re-renders them with the new content.
 */

const { posts, postItems, items } = schema;

const tone = z.enum(["gray", "violet", "blue", "cyan", "green", "amber", "orange", "pink"]);
const seed = z.number().int().min(0).max(1_000_000);
export const art = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("shapes"), color: tone, seed }),
  z.object({ kind: z.literal("image"), url: z.string().regex(/^\/uploads\/[0-9a-f-]{36}\.(png|jpg|webp|gif)$/, "Upload the image again."), color: tone, seed }),
  z.object({ kind: z.literal("none"), color: tone, seed }),
]);

export const content = z.object({
  title: z.string().trim().max(120, "Keep the title under 120 characters."),
  body: z.string().max(20_000, "That’s a very long post. Trim it a little."),
  version: z
    .string()
    .trim()
    .max(16, "Keep the version short, like 2.9.")
    .transform((v) => v.replace(/^v/i, "")),
  tags: z.array(z.enum(["new", "improved", "fixed"])).max(3),
  items: z.array(z.uuid("That item isn’t on this board.")).max(100),
  art,
});
export type PostContent = z.input<typeof content>;

export const state = z.object({
  status: z.enum(["draft", "scheduled", "published"]),
  publishAt: z.iso.datetime().nullable(),
  publishedAt: z.iso.datetime().nullable(),
});
export type PostState = z.infer<typeof state>;

const id = z.uuid("That post doesn’t exist.");

type Post = typeof posts.$inferSelect;

export async function ownPost(actor: Actor, postId: string) {
  const post = await db.query.posts.findFirst({ where: and(eq(posts.id, id.parse(postId)), eq(posts.boardId, actor.board.id)) });
  if (!post) throw new AdminError("That post is gone. Someone may have deleted it.");
  return post;
}

/** The post's current content, for an Undo, or to change part of it. */
export async function snapshot(post: Post): Promise<{ content: PostContent; state: PostState }> {
  const links = await db.select({ itemId: postItems.itemId }).from(postItems).where(eq(postItems.postId, post.id));
  const a = post.art as (PostArt & { color?: string; seed?: number }) | null;
  return {
    content: {
      title: post.title,
      body: post.body,
      version: post.version ?? "",
      tags: post.tags.filter((t): t is "new" | "improved" | "fixed" => ["new", "improved", "fixed"].includes(t)),
      items: links.map((l) => l.itemId),
      art: art.safeParse(a).success ? (a as z.infer<typeof art>) : { kind: "shapes", color: "violet", seed: 0 },
    },
    state: stateOf(post),
  };
}

export const stateOf = (p: Post): PostState => ({
  status: p.status,
  publishAt: p.publishAt?.toISOString() ?? null,
  publishedAt: p.publishedAt?.toISOString() ?? null,
});

/** Writes the content fields and the linked items (only this board's items). */
export async function writeContent(actor: Actor, postId: string | null, c: z.infer<typeof content>, extra: Partial<typeof posts.$inferInsert> = {}) {
  const boardId = actor.board.id;
  const linked = c.items.length ? (await db.select({ id: items.id }).from(items).where(and(eq(items.boardId, boardId), inArray(items.id, c.items)))).map((r) => r.id) : [];
  const fields = {
    title: c.title,
    body: c.body,
    version: c.version || null,
    tags: c.tags,
    art: c.art as PostArt, // carries `color` and `seed` on every kind (JSON, no migration)
    ...extra,
  };
  return db.transaction(async (tx) => {
    let pid = postId;
    if (pid) await tx.update(posts).set(fields).where(and(eq(posts.id, pid), eq(posts.boardId, boardId)));
    else [{ id: pid }] = await tx.insert(posts).values({ ...fields, boardId, authorId: actor.user.id }).returning({ id: posts.id });
    await tx.delete(postItems).where(eq(postItems.postId, pid!));
    if (linked.length) await tx.insert(postItems).values(linked.map((itemId) => ({ postId: pid!, itemId })));
    return pid!;
  });
}

type Notify = { subscribers: boolean; voters: boolean };

/** Who the team chose to email the last time this post was published or scheduled. */
async function lastChoice(boardId: string, postId: string): Promise<Notify | null> {
  const [row] = await db
    .select({ data: schema.activity.data })
    .from(schema.activity)
    .where(and(eq(schema.activity.boardId, boardId), eq(schema.activity.postId, postId), inArray(schema.activity.kind, ["published", "scheduled"])))
    .orderBy(desc(schema.activity.createdAt))
    .limit(1);
  const wanted = row?.data.wanted as Notify | undefined;
  return wanted ? { subscribers: !!wanted.subscribers, voters: !!wanted.voters } : null;
}

/**
 * Queues the post's emails again with what it says now, sending at `at` (its scheduled time, or when the waiting
 * ones were due). Only when something is still waiting to go, unless `always`.
 */
export async function requeue(actor: Actor, postId: string, at: Date | null, always = false) {
  const boardId = actor.board.id;
  const group = postGroup(postId);
  const [{ due }] = await db
    .select({ due: min(schema.outbox.sendAfter) })
    .from(schema.outbox)
    .where(and(eq(schema.outbox.boardId, boardId), eq(schema.outbox.group, group), isNull(schema.outbox.sentAt), isNull(schema.outbox.cancelledAt)));
  if (!due && !always) return;
  const choice = await lastChoice(boardId, postId);
  await cancelGroup(boardId, group);
  if (!choice) return;
  const when = at ?? due ?? new Date();
  await notifyPost(actor.board, { postId, ...choice, delay: Math.max(0, when.getTime() - Date.now()), by: signer(actor) });
}

/** Autosave and "Save draft": the content of a new post, a draft or a scheduled post (it stays scheduled). */
export async function savePost(actor: Actor, postId: string | null, input: PostContent): Promise<ActionResult<{ id: string }>> {
  const c = content.parse(input);
  if (postId) {
    const post = await ownPost(actor, postId);
    if (effective(post).status === "published") return { ok: false, error: "This post is live. Use Update post to change it." };
    await writeContent(actor, post.id, c);
    if (post.status !== "draft") refreshFor(actor);
    // A scheduled post's emails were rendered when it was scheduled: render them again with the new content.
    if (post.status === "scheduled") await requeue(actor, post.id, post.publishAt);
    return { ok: true, id: post.id };
  }
  const newId = await writeContent(actor, null, c, { status: "draft" });
  await logActivity(actor, { postId: newId }, "created");
  return { ok: true, id: newId };
}

function readyToPublish(c: z.infer<typeof content>) {
  if (c.title.length < 2) throw Object.assign(new Error(), { issues: [{ message: "Give it a title first.", path: ["title"] }] });
  if (!c.body.trim()) throw Object.assign(new Error(), { issues: [{ message: "Add a few words or a line about what changed.", path: ["body"] }] });
}

const publishOpts = z.object({
  when: z.enum(["now", "schedule"]),
  publishAt: z.iso.datetime({ offset: true, message: "Give the time as an ISO date and time, like 2026-12-01T09:00:00Z." }).nullable(),
  notify: z.object({ subscribers: z.boolean(), voters: z.boolean() }),
});
export type PublishOpts = z.input<typeof publishOpts>;

/**
 * Publish now or schedule, with the content as it is in the composer. Returns what the post was before, so Undo
 * can put it back (a new post goes back to being a draft).
 */
export async function publishPost(actor: Actor, postId: string | null, input: PostContent, opts: PublishOpts): Promise<ActionResult<{ id: string; before: PostState }>> {
  const boardId = actor.board.id;
  const c = content.parse(input);
  const o = publishOpts.parse(opts);
  readyToPublish(c);
  const post = postId ? await ownPost(actor, postId) : null;
  if (post && effective(post).status === "published") return { ok: false, error: "This post is already live. Use Update post." };
  const before: PostState = post ? stateOf(post) : { status: "draft", publishAt: null, publishedAt: null };

  let at = new Date();
  if (o.when === "schedule") {
    at = new Date(o.publishAt ?? "");
    if (!(at.getTime() > Date.now() + 60_000)) return { ok: false, error: "Pick a time in the future.", field: "publishAt" };
  }
  const pid = await writeContent(
    actor,
    post?.id ?? null,
    c,
    o.when === "now" ? { status: "published", publishedAt: at, publishAt: null } : { status: "scheduled", publishAt: at, publishedAt: null },
  );
  if (!post) await logActivity(actor, { postId: pid }, "created");

  const [subscribers, voters] = await Promise.all([subscriberCount(boardId), voterCount(boardId, c.items)]);
  // A rescheduled post's earlier emails make way for these.
  await cancelGroup(boardId, postGroup(pid));
  const told = await notifyPost(actor.board, {
    postId: pid,
    ...o.notify,
    delay: o.when === "now" ? UNDO_WINDOW : at.getTime() - Date.now(),
    by: signer(actor),
  });
  await logActivity(actor, { postId: pid }, o.when === "now" ? "published" : "scheduled", {
    ...(o.when === "schedule" ? { publishAt: at.toISOString() } : {}),
    notify: told.subscribers + told.voters > 0,
    wanted: o.notify,
    subscribers: o.notify.subscribers ? subscribers : 0,
    voters: o.notify.voters ? voters : 0,
    told,
  });
  refreshFor(actor);
  return { ok: true, id: pid, before };
}

/** "Update post": new content for a live post. Nobody is emailed. Returns the old content for Undo. */
export async function updatePost(actor: Actor, postId: string, input: PostContent): Promise<ActionResult<{ before: { content: PostContent; state: PostState } }>> {
  const c = content.parse(input);
  readyToPublish(c);
  const post = await ownPost(actor, postId);
  const eff = effective(post);
  if (eff.status !== "published") return { ok: false, error: "This post isn’t live yet. Publish it instead." };
  const before = await snapshot(post);
  // A scheduled post whose time has come is published for good now.
  await writeContent(actor, post.id, c, post.status === "scheduled" ? { status: "published", publishedAt: eff.at } : {});
  // Emails still waiting to go (inside the minute after publishing) go out with the new content.
  await requeue(actor, post.id, null);
  await logActivity(actor, { postId: post.id }, "updated", { notify: false });
  refreshFor(actor);
  return { ok: true, before };
}
