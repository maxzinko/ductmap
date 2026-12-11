"use server";

import { runChecks, type Check } from "@/lib/server/checks";
import { currentUser } from "@/lib/server/session";
import { openedHost, runsInstance } from "@/lib/server/setup";

/** "Check again" on /admin/health: runs the server checks again. The owner of a self-hosted instance only. */
export async function recheck(): Promise<{ ok: true; checks: Check[]; at: number } | { ok: false; error: string }> {
  try {
    const user = await currentUser();
    if (!user) return { ok: false, error: "Your session ended. Sign in again." };
    if (!(await runsInstance(user.id))) return { ok: false, error: "Only the owner of this Ductmap can see its health." };
    return { ok: true, checks: await runChecks(await openedHost()), at: Date.now() };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Something went wrong. The server log has details." };
  }
}
