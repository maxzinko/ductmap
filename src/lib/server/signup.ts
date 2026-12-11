import "server-only";
import { and, count, eq, gt, inArray, isNull, lt, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { billingOn, startTrial } from "./billing";
import { boardSettingsDefaults } from "@/db/schema";
import { LIMITS } from "./limits";
import { DEFAULT_STATUSES } from "@/db/defaults";
import { DRAFT_HOURS, draftSchema, parseReservedOwners, slugAlternatives, slugRule, tonesFor, type Draft } from "@/lib/signup";

/**
 * Cloud sign-up on the server (prototypes/31-onboarding.html): drafts of the page someone is building, the link's
 * availability, and making the board once they've signed in. The rules themselves are in src/lib/signup.ts.
 */

export class SignupError extends Error {
  constructor(
    readonly code: "gone" | "used" | "taken" | "reserved" | "incomplete" | "limit",
    message: string,
  ) {
    super(message);
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isDraftId = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

const owners = () => parseReservedOwners(process.env.RESERVED_SLUG_OWNERS);

/* ---------- drafts ---------- */

export async function createDraft(data: Draft, now = new Date()): Promise<string> {
  const parsed = draftSchema.parse(data);
  const [row] = await db
    .insert(schema.signupDrafts)
    .values({ data: parsed, expiresAt: new Date(now.getTime() + DRAFT_HOURS * 3600_000) })
    .returning({ id: schema.signupDrafts.id });
  return row.id;
}

/** A draft that's still open (not used, not expired), or null. */
export async function openDraft(id: string, now = new Date()) {
  if (!isDraftId(id)) return null;
  const row = await db.query.signupDrafts.findFirst({
    where: and(eq(schema.signupDrafts.id, id), isNull(schema.signupDrafts.usedAt), gt(schema.signupDrafts.expiresAt, now)),
  });
  if (!row) return null;
  const parsed = draftSchema.safeParse(row.data);
  return parsed.success ? { id: row.id, data: parsed.data } : null;
}

/** Any draft by id, used or not, for the live step. */
export async function draftRow(id: string) {
  if (!isDraftId(id)) return null;
  return (await db.query.signupDrafts.findFirst({ where: eq(schema.signupDrafts.id, id) })) ?? null;
}

/** Replaces an open draft's data. Throws a zod error when it doesn't fit, SignupError when the draft is gone. */
export async function saveDraft(id: string, data: Draft, now = new Date()): Promise<void> {
  const parsed = draftSchema.parse(data);
  if (!isDraftId(id)) throw new SignupError("gone", "This page draft ran out. Start again.");
  const done = await db
    .update(schema.signupDrafts)
    .set({ data: parsed })
    .where(and(eq(schema.signupDrafts.id, id), isNull(schema.signupDrafts.usedAt), gt(schema.signupDrafts.expiresAt, now)))
    .returning({ id: schema.signupDrafts.id });
  if (!done.length) throw new SignupError("gone", "This page draft ran out or is already live. Start again.");
}

/**
 * Deletes drafts older than a day, used or not (the board, once made, doesn't need its draft). `ids` limits it to those
 * drafts (tests, which share a database with other tests' drafts).
 */
export async function pruneDrafts(now = new Date(), ids?: string[]): Promise<number> {
  const old = lt(schema.signupDrafts.expiresAt, now);
  const gone = await db
    .delete(schema.signupDrafts)
    .where(ids ? and(old, inArray(schema.signupDrafts.id, ids)) : old)
    .returning({ id: schema.signupDrafts.id });
  return gone.length;
}

/* ---------- the link ---------- */

export type SlugState = "ok" | "taken" | "invalid" | "reserved";

/**
 * Whether a link is free for this person (`email` null when signed out), with up to three free alternatives when it
 * isn't. Advisory: making the board checks again, and the unique index has the last word.
 */
export async function slugStatus(slug: string, email: string | null): Promise<{ state: SlugState; alternatives: string[] }> {
  const rule = slugRule(slug, email, owners());
  if (rule === "invalid") return { state: "invalid", alternatives: [] };
  const candidates = slugAlternatives(slug).filter((x) => slugRule(x, email, owners()) === "ok");
  const taken = new Set(
    (
      await db
        .select({ slug: schema.boards.slug })
        .from(schema.boards)
        .where(inArray(schema.boards.slug, [slug, ...candidates]))
    ).map((r) => r.slug),
  );
  const alternatives = candidates.filter((x) => !taken.has(x)).slice(0, 3);
  if (rule === "reserved") return { state: "reserved", alternatives };
  return taken.has(slug) ? { state: "taken", alternatives } : { state: "ok", alternatives: [] };
}

/* ---------- making the board ---------- */

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * How many boards one account may make: `LIMITS.boardsPerDay` new ones a day and `LIMITS.boardsOwned` owned at once,
 * so one sign-up can't turn into a hundred spam pages. Counts the boards it owns now (a deleted board no longer
 * counts). Throws SignupError("limit"). Takes a per-account lock, so two drafts finishing at once are counted in turn.
 */
export async function boardLimit(tx: Tx, userId: string, now = new Date()) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`boards-of:${userId}`}))`);
  const dayAgo = new Date(now.getTime() - 86_400_000).toISOString();
  const [owned] = await tx
    .select({ all: count(), today: sql<number>`(count(*) filter (where ${schema.boards.createdAt} > ${dayAgo}::timestamptz))::int` })
    .from(schema.members)
    .innerJoin(schema.boards, eq(schema.boards.id, schema.members.boardId))
    .where(and(eq(schema.members.userId, userId), eq(schema.members.role, "owner")));
  if ((owned?.today ?? 0) >= LIMITS.boardsPerDay) {
    throw new SignupError("limit", `You’ve made ${LIMITS.boardsPerDay} boards today, the most for one day. Try again tomorrow.`);
  }
  if ((owned?.all ?? 0) >= LIMITS.boardsOwned) {
    throw new SignupError("limit", `One account can own up to ${LIMITS.boardsOwned} boards. Delete one you don’t use, or write to us for more.`);
  }
}

const isUniqueViolation = (error: unknown, constraint: string) => {
  const e = error as { code?: string; constraint_name?: string; cause?: { code?: string; constraint_name?: string } };
  const pg = e?.code ? e : e?.cause;
  return pg?.code === "23505" && (pg.constraint_name ?? "").includes(constraint);
};

/**
 * Makes the board from a draft, for the signed-in user, in one transaction: the board, its four statuses, any items,
 * and the user as its owner; then marks the draft used. Opening the link twice (or two tabs at once) finds the board
 * the first one made, because the draft row is locked while it's read. Two drafts after the same link: the unique
 * index lets one through, and the other gets "taken".
 */
export async function finishDraft(user: { id: string; email: string }, draftId: string, now = new Date()): Promise<{ boardId: string; slug: string; created: boolean }> {
  if (!isDraftId(draftId)) throw new SignupError("gone", "We couldn’t find that page draft. Start again.");
  try {
    return await db.transaction(async (tx) => {
      const [row] = await tx.select().from(schema.signupDrafts).where(eq(schema.signupDrafts.id, draftId)).for("update");
      if (!row) throw new SignupError("gone", "We couldn’t find that page draft. It may have run out. Start again.");
      if (row.usedAt) {
        if (row.boardId) {
          const member = await tx.query.members.findFirst({
            where: and(eq(schema.members.boardId, row.boardId), eq(schema.members.userId, user.id)),
          });
          if (member) {
            const board = await tx.query.boards.findFirst({ where: eq(schema.boards.id, row.boardId), columns: { slug: true } });
            if (board) return { boardId: row.boardId, slug: board.slug, created: false };
          }
        }
        throw new SignupError("used", "That page is already live, under another account.");
      }
      if (row.expiresAt <= now) throw new SignupError("gone", "This page draft ran out. Start again.");

      const data = draftSchema.parse(row.data);
      await boardLimit(tx, user.id, now);
      if (!data.site.name) throw new SignupError("incomplete", "Give your product a name first.");
      if (!data.slug) throw new SignupError("incomplete", "Pick your link first.");
      // A reserved link goes to its owner only once that address is proven (signed in by link, code, or a provider
      // that verified it).
      const owner = await tx.query.users.findFirst({ where: eq(schema.users.id, user.id), columns: { emailVerified: true } });
      if (slugRule(data.slug, owner?.emailVerified ? user.email : "", owners()) !== "ok") {
        throw new SignupError("reserved", `${data.slug} is reserved. Pick another link.`);
      }

      const [board] = await tx
        .insert(schema.boards)
        .values({
          slug: data.slug,
          name: data.site.name,
          tagline: data.site.tagline || null,
          websiteUrl: data.site.url,
          brandColor: data.site.color,
          logoUrl: data.site.logoUrl,
          // A new cloud board starts on its Pro trial when billing is on (src/lib/server/billing.ts).
          plan: billingOn() ? "paid" : "free",
          settings: {
            ...boardSettingsDefaults,
            sections: data.sections,
            requests: { ...boardSettingsDefaults.requests, whoCanPost: data.whoCanPost },
          },
        })
        .returning({ id: schema.boards.id });
      await startTrial(tx, board.id, now);

      const tones = tonesFor(data.site.color);
      const statuses = await tx
        .insert(schema.statuses)
        .values(
          DEFAULT_STATUSES.map((s, position) => ({
            ...s,
            boardId: board.id,
            position,
            label: data.statuses[s.kind],
            color: tones[s.kind],
            hidden: s.kind === "backlog" && data.hideBacklog,
          })),
        )
        .returning({ id: schema.statuses.id, kind: schema.statuses.kind });
      const statusOf = Object.fromEntries(statuses.map((s) => [s.kind, s.id]));

      const items = data.sections.roadmap ? data.items : [];
      if (items.length) {
        const order: Record<string, number> = {};
        await tx.insert(schema.items).values(
          items.map((i) => ({
            boardId: board.id,
            statusId: statusOf[i.kind],
            title: i.title,
            type: i.type,
            description: i.sample ? "A sample item to show what your roadmap looks like. Edit it or delete it in the admin." : "",
            position: (order[i.kind] = (order[i.kind] ?? -1) + 1),
            shippedOn: i.kind === "done" ? now.toISOString().slice(0, 10) : null,
          })),
        );
      }

      await tx.insert(schema.members).values({ boardId: board.id, userId: user.id, role: "owner" });
      await tx.update(schema.signupDrafts).set({ usedAt: now, boardId: board.id }).where(eq(schema.signupDrafts.id, draftId));
      return { boardId: board.id, slug: data.slug, created: true };
    });
  } catch (error) {
    if (isUniqueViolation(error, "boards_slug")) {
      throw new SignupError("taken", "Someone took that link a moment ago. Pick another one.");
    }
    throw error;
  }
}

/** What the live step shows about a board this user just made from `draftId`, or null if it isn't theirs. */
export async function liveBoard(draftId: string, userId: string) {
  const row = await draftRow(draftId);
  if (!row?.usedAt || !row.boardId) return null;
  const member = await db.query.members.findFirst({
    where: and(eq(schema.members.boardId, row.boardId), eq(schema.members.userId, userId)),
  });
  if (!member) return null;
  const board = await db.query.boards.findFirst({ where: eq(schema.boards.id, row.boardId) });
  return board ?? null;
}
