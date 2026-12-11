import "server-only";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { FREE_TEAMMATES } from "@/lib/pricing";

type Q = Pick<typeof db, "select">;

/**
 * Free fits `FREE_TEAMMATES` people, counting open invites. Fair use: nobody already on the team is ever removed,
 * and renewing an open invite is always fine. Only new seats past the limit are refused: a new invite, or an undo
 * that would bring someone back. Returns the sentence to show, or null when there's room. `emails` are the addresses
 * being invited (already-invited ones don't take a new seat); `extra` counts seats an undo brings back.
 */
export async function seatProblem(boardId: string, add: { emails?: string[]; extra?: number }, q: Q = db): Promise<string | null> {
  const [members, invites] = await Promise.all([
    q.select({ n: sql<number>`count(*)::int` }).from(schema.members).where(eq(schema.members.boardId, boardId)),
    q
      .select({ email: schema.invites.email })
      .from(schema.invites)
      .where(and(eq(schema.invites.boardId, boardId), isNull(schema.invites.acceptedAt))),
  ]);
  const invited = new Set(invites.map((i) => i.email.toLowerCase()));
  const adding = (add.emails ?? []).filter((e) => !invited.has(e.toLowerCase())).length + (add.extra ?? 0);
  const taken = members[0].n + invited.size;
  if (!adding || taken + adding <= FREE_TEAMMATES) return null;
  const room = Math.max(0, FREE_TEAMMATES - taken);
  if (add.extra) return `Free fits ${FREE_TEAMMATES} people, invites included, and the team is full, so this can’t come back. Pro has no limit: see Plan & billing.`;
  return `Free fits ${FREE_TEAMMATES} people, invites included${room ? `, so there’s room for ${room} more` : ", and the team is full"}. Pro has no limit: see Plan & billing.`;
}
