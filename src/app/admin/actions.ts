"use server";

import { z } from "zod";
import { action, adminScope, AdminError, rememberBoard, type ActionResult } from "@/lib/server/admin";
import { sendLink } from "@/app/sign-in/send";
import { mode } from "@/lib/server/instance";
import { currentUser, roleOn } from "@/lib/server/session";

/**
 * The board switcher in the admin's top bar (components/admin/BoardSwitcher.tsx). The page reloads after a switch,
 * so every screen shows the new board's data.
 */

const BoardId = z.uuid({ message: "That board is gone. Reload the page." });

/** Makes `boardId` this browser's current board, if the signed-in user is on its team. */
export async function switchBoard(boardId: string): Promise<ActionResult> {
  return action(async () => {
    const id = BoardId.parse(boardId);
    const user = await currentUser();
    if (!user) throw new AdminError("Your session ended. Sign in again.");
    if (!(await roleOn(user.id, id))) throw new AdminError("You’re not on that board’s team any more. Reload the page.");
    await rememberBoard(id);
    return { ok: true };
  });
}

/** The board this browser's admin is on right now. A tab that shows another one reloads (a switch in another tab). */
export async function currentBoardId(): Promise<string | null> {
  return (await adminScope())?.board.id ?? null;
}

/**
 * "Email me a link" on the admin's verify notice (components/admin/Notices.tsx): the same sign-in email as /sign-in, to
 * the signed-in person's own address. Opening it (or typing its code) marks the address verified, which lets their
 * boards into search engines in the cloud. Limited like every sign-in email.
 */
export async function emailVerifyLink(): Promise<ActionResult> {
  return action(async () => {
    const user = await currentUser();
    if (!user) throw new AdminError("Your session ended. Sign in again.");
    // The notice is cloud only; self-hosted instances email only their own team, when they sign in.
    if (mode() !== "cloud") throw new AdminError("Sign out and sign in again with your email to confirm it.");
    const email = user.email.toLowerCase();
    const { sent, limited } = await sendLink(email, "/admin");
    if (limited) throw new AdminError("We sent a few already. Check your inbox and spam folder.");
    if (!sent) throw new AdminError("We just sent one. Give it a moment, or check your spam folder.");
    return { ok: true };
  });
}
