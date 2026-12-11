import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { mode } from "@/lib/server/instance";
import { ADMIN_PATH_HEADER, safeNext } from "@/lib/safe-next";
import { adminScope, type AdminScope } from "@/lib/server/admin";
import { requireUser, type TeamUser } from "@/lib/server/session";

/**
 * Who is in the admin, read once per request for the layout's parts (they share it).
 * Signed out, or a session that ran out, goes to sign-in and comes back to the same page. Signed in but on no team
 * gives `scope: null` (the layout shows the no-team screen); in the cloud it goes to /start to make a board.
 */
export const adminFrame = cache(async (): Promise<{ user: TeamUser; scope: AdminScope | null }> => {
  await connection(); // request time only: the session check reads the clock
  const scope = await adminScope();
  if (scope) return { user: scope.user, scope };
  const back = (await headers()).get(ADMIN_PATH_HEADER);
  const user = await requireUser(safeNext(back ?? "/admin"));
  // In the cloud, an account with no board is someone who signed up and hasn't made their page yet.
  if (mode() === "cloud") redirect("/start");
  return { user, scope: null };
});
