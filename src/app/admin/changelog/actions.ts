"use server";

import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { geminiDraft, AiError, type AiDraft } from "@/lib/changelog-ai";
import { itemTag } from "@/lib/changelog-draft";
import { action, forBoard, logActivity, refresh, type ActionResult } from "@/lib/server/admin";
import { effective } from "@/lib/server/admin-changelog";
import { extras } from "@/lib/server/instance";
import { postGroup } from "@/lib/server/notify";
import * as ops from "@/lib/server/ops/changelog";
import { content, ownPost, requeue, state, stateOf, writeContent, type PostContent, type PostState } from "@/lib/server/ops/changelog";
import { cancelGroup } from "@/lib/server/outbox";
import { saveImage } from "@/lib/server/uploads";

/**
 * Changelog actions (prototype 33). Editors and up can write, publish, schedule, unpublish and delete. Saving,
 * publishing and updating live in src/lib/server/ops/changelog.ts, shared with the agents' MCP tools; these check
 * the session and the board with `forBoard`, then call them. Every action validates, scopes each query to the
 * board, logs to the post's history and refreshes the public page when what it shows may have changed. Undo is a
 * real inverse: `restorePost` puts back what an action returned.
 */

const { posts, items } = schema;

export type { PostContent };

/** Autosave and "Save draft": the content of a new post, a draft or a scheduled post (it stays scheduled). */
export async function savePost(boardId: string, postId: string | null, input: PostContent): Promise<ActionResult<{ id: string }>> {
  return action(async () => ops.savePost(await forBoard("editor", boardId), postId, input));
}

/**
 * Publish now or schedule, with the content as it is in the composer. Returns what the post was before, so Undo
 * can put it back (a new post goes back to being a draft).
 */
export async function publishPost(boardId: string, postId: string | null, input: PostContent, opts: ops.PublishOpts): Promise<ActionResult<{ id: string; before: PostState }>> {
  return action(async () => ops.publishPost(await forBoard("editor", boardId), postId, input, opts));
}

/** "Update post": new content for a live post. Nobody is emailed. Returns the old content for Undo. */
export async function updatePost(boardId: string, postId: string, input: PostContent): Promise<ActionResult<{ before: { content: PostContent; state: PostState } }>> {
  return action(async () => ops.updatePost(await forBoard("editor", boardId), postId, input));
}

/** Unpublish, unschedule or "Move to drafts". Returns the state before, for Undo. */
export async function makeDraft(boardId: string, postId: string): Promise<ActionResult<{ before: PostState }>> {
  return action<{ before: PostState }>(async () => {
    const scope = await forBoard("editor", boardId);
    const post = await ownPost(scope, postId);
    const eff = effective(post);
    // A due scheduled post was live: Undo should bring it back as published at the time it went out.
    const before: PostState = post.status === "scheduled" && eff.status === "published" ? { status: "published", publishAt: null, publishedAt: eff.at!.toISOString() } : stateOf(post);
    await db
      .update(posts)
      .set({ status: "draft", publishAt: null, publishedAt: null })
      .where(and(eq(posts.id, post.id), eq(posts.boardId, scope.board.id)));
    // Back to a draft: nobody hears about it (emails that already went stay sent).
    await cancelGroup(scope.board.id, postGroup(post.id));
    await logActivity(scope, { postId: post.id }, eff.status === "published" ? "unpublished" : "unscheduled");
    refresh(scope.board.id);
    return { ok: true, before };
  });
}

/** Undo: puts back a post's state (and content, after Update post) as an earlier action returned it. */
export async function restorePost(boardId: string, postId: string, input: { state: PostState; content?: PostContent }): Promise<ActionResult> {
  return action(async () => {
    const scope = await forBoard("editor", boardId);
    const post = await ownPost(scope, postId);
    const s = state.parse(input.state);
    const fields = { status: s.status, publishAt: s.publishAt ? new Date(s.publishAt) : null, publishedAt: s.publishedAt ? new Date(s.publishedAt) : null };
    if (input.content) await writeContent(scope, post.id, content.parse(input.content), fields);
    else await db.update(posts).set(fields).where(and(eq(posts.id, post.id), eq(posts.boardId, scope.board.id)));
    // Undo of a publish: its emails haven't gone yet, so stop them. Back to scheduled (an unschedule's Undo): queue
    // them again for that time. Back to the content before an update: re-render what's still waiting.
    const future = s.status === "scheduled" && fields.publishAt && fields.publishAt.getTime() > Date.now();
    if (future) await requeue(scope, post.id, fields.publishAt, true);
    else if (s.status === "published" && input.content) await requeue(scope, post.id, null);
    else await cancelGroup(scope.board.id, postGroup(post.id));
    await logActivity(scope, { postId: post.id }, "restored", { status: s.status });
    refresh(scope.board.id);
    return { ok: true };
  });
}

export async function deletePost(boardId: string, postId: string): Promise<ActionResult> {
  return action(async () => {
    const scope = await forBoard("editor", boardId);
    const post = await ownPost(scope, postId);
    await db.delete(posts).where(and(eq(posts.id, post.id), eq(posts.boardId, scope.board.id)));
    await cancelGroup(scope.board.id, postGroup(post.id));
    refresh(scope.board.id);
    return { ok: true };
  });
}

/** Hero art: an uploaded image, saved like a logo. Returns where it's served from. */
export async function uploadArt(boardId: string, form: FormData): Promise<ActionResult<{ url: string }>> {
  return action<{ url: string }>(async () => {
    await forBoard("editor", boardId);
    const file = form.get("image");
    if (!(file instanceof File) || !file.size) return { ok: false, error: "Choose an image." };
    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) return { ok: false, error: "That isn’t a PNG, JPG, WebP or GIF image." };
    try {
      return { ok: true, url: await saveImage(new Uint8Array(await file.arrayBuffer())) };
    } catch (error) {
      return { ok: false, error: (error as Error).message };
    }
  });
}

/** "Draft with AI": Gemini writes a title, text and one line per item from the picked shipped items, in a tone. */
export async function draftWithAi(boardId: string, itemIds: string[], tone: "friendly" | "concise" | "detailed"): Promise<ActionResult<{ draft: AiDraft }>> {
  return action<{ draft: AiDraft }>(async () => {
    const scope = await forBoard("editor", boardId);
    const ids = z.array(z.uuid()).min(1, "Pick shipped items first.").max(30).parse(itemIds);
    const t = z.enum(["friendly", "concise", "detailed"]).parse(tone);
    const key = (await extras()).gemini?.key;
    if (!key) return { ok: false, error: "Add a Gemini API key to use this." };
    const rows = await db
      .select({ id: items.id, title: items.title, type: items.type, description: items.description })
      .from(items)
      .where(and(eq(items.boardId, scope.board.id), inArray(items.id, ids)));
    if (!rows.length) return { ok: false, error: "Those items are gone." };
    try {
      const draft = await geminiDraft({
        key,
        product: { name: scope.board.name, tagline: scope.board.tagline },
        items: ids.map((i) => rows.find((r) => r.id === i)).filter((r) => !!r).map((r) => ({ ...r, tag: itemTag(r) })),
        tone: t,
      });
      return { ok: true, draft };
    } catch (error) {
      if (error instanceof AiError) return { ok: false, error: error.message };
      throw error;
    }
  });
}
