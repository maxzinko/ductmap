import "server-only";
import { revalidateTag } from "next/cache";
import { cookies } from "next/headers";
import { DRAFT_COOKIE } from "@/lib/signup";
import { rememberBoard } from "@/lib/server/admin";
import { finishDraft, SignupError } from "@/lib/server/signup";
import type { TeamUser } from "@/lib/server/session";

export type Completed = { ok: true; boardId: string } | { ok: false; code: SignupError["code"]; error: string };

/**
 * Makes the board from the draft for this user (see finishDraft), then points this browser's admin at it (the
 * `ductmap_board` cookie picks the current board) and forgets the draft. Used by /start/finish and by "Put it live"
 * on the account step. Only from a route handler or a server action (it sets cookies).
 */
export async function completeSignup(user: TeamUser, draftId: string): Promise<Completed> {
  try {
    const { boardId, slug } = await finishDraft(user, draftId);
    await rememberBoard(boardId);
    (await cookies()).delete(DRAFT_COOKIE);
    // The new board's host may have been looked up (and remembered as empty) while its link was being picked.
    revalidateTag(`host:${slug}.${process.env.ROOT_DOMAIN ?? ""}`, { expire: 0 });
    return { ok: true, boardId };
  } catch (error) {
    if (error instanceof SignupError) return { ok: false, code: error.code, error: error.message };
    throw error;
  }
}

/** Where /start shows what went wrong (`?e=`), and the step it goes back to. */
export function failedPath(draftId: string, code: SignupError["code"]): string {
  if (code === "gone" || code === "used" || code === "limit") return `/start?e=${code}`;
  const step = code === "incomplete" ? "website" : "link";
  return `/start?d=${encodeURIComponent(draftId)}&e=${code}#${step}`;
}
