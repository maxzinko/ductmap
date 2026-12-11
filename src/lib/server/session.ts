import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { db, schema } from "@/db";
import { getAuth } from "./auth";

/**
 * The data access layer for the team: who is signed in and which boards they can manage. Pages and server
 * actions check access here, never in the UI. A session read is request data, so callers sit behind <Suspense>.
 */

export type TeamUser = { id: string; name: string; email: string; image: string | null };
export type Role = (typeof schema.memberRole.enumValues)[number];

export async function currentUser(): Promise<TeamUser | null> {
  // Request data first: during a build this stops here, before getAuth() can reach for the database.
  const h = await headers();
  const auth = await getAuth();
  const session = await auth.api.getSession({ headers: h });
  if (!session) return null;
  const { id, name, email, image } = session.user;
  return { id, name, email, image: image ?? null };
}

/** The signed-in user, or a redirect to sign-in that comes back to `next`. */
export async function requireUser(next = "/admin"): Promise<TeamUser> {
  const user = await currentUser();
  if (!user) redirect(`/sign-in?next=${encodeURIComponent(next)}`);
  return user;
}

export async function boardsOf(userId: string) {
  return db
    .select({ id: schema.boards.id, name: schema.boards.name, slug: schema.boards.slug, role: schema.members.role })
    .from(schema.members)
    .innerJoin(schema.boards, eq(schema.boards.id, schema.members.boardId))
    .where(eq(schema.members.userId, userId))
    .orderBy(asc(schema.boards.createdAt));
}

export async function roleOn(userId: string, boardId: string): Promise<Role | null> {
  const row = await db.query.members.findFirst({
    where: and(eq(schema.members.userId, userId), eq(schema.members.boardId, boardId)),
  });
  return row?.role ?? null;
}

const RANK: Record<Role, number> = { editor: 0, admin: 1, owner: 2 };

/** For server actions: throws unless the signed-in user has at least `min` on the board. */
export async function assertRole(boardId: string, min: Role): Promise<TeamUser> {
  const user = await currentUser();
  if (!user) throw new Error("Sign in first.");
  const role = await roleOn(user.id, boardId);
  if (!role || RANK[role] < RANK[min]) throw new Error("You don’t have access to that.");
  return user;
}
