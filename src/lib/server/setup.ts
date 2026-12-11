import "server-only";
import { asc, eq } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { db, schema } from "@/db";
import { boardSettingsDefaults, type BoardSettings } from "@/db/schema";
import { DEFAULT_STATUSES, slugify } from "@/db/defaults";
import { appUrl, emailConfig, extras, instanceRow, mode, setupPending } from "./instance";
import { currentUser, roleOn, type TeamUser } from "./session";
import { SETUP_COOKIE, tokenMatches } from "./setup-token";

/**
 * Access rules and reads for the first-run wizard (prototypes/39-selfhost-setup.html).
 *
 * - Only a self-hosted instance that hasn't finished setup has a wizard.
 * - Every step needs the setup token (kept in an httpOnly cookie after the first step).
 * - The steps after "Owner" also need the owner to be signed in; the Owner step signs them in.
 * - Finishing clears the token, so the wizard can't be reopened.
 */

export class SetupError extends Error {}

export async function openedHost() {
  const h = await headers();
  return (h.get("x-forwarded-host") ?? h.get("host") ?? "localhost").split(",")[0].trim().toLowerCase();
}

export async function hasSetupAccess() {
  if (mode() !== "self" || !(await setupPending())) return false;
  return tokenMatches((await cookies()).get(SETUP_COOKIE)?.value);
}

export async function guardToken() {
  if (!(await hasSetupAccess())) throw new SetupError("Enter the setup token first.");
}

export async function guardOwner(): Promise<TeamUser> {
  await guardToken();
  const user = await currentUser();
  if (!user) throw new SetupError("Create the owner account first.");
  return user;
}

export const firstBoard = () => db.query.boards.findFirst({ orderBy: asc(schema.boards.createdAt) });

/**
 * Whether `userId` runs this instance, so can open Server health (/admin/health): the owner of a self-hosted
 * instance's first board. Never in the cloud. The admin's menu, the page and its action all ask this.
 */
export async function runsInstance(userId: string): Promise<boolean> {
  if (mode() === "cloud") return false;
  const board = await firstBoard();
  return !!board && (await roleOn(userId, board.id)) === "owner";
}

/** Creates the instance's board (or updates it when the owner comes back to the step) and makes `owner` its owner. */
export async function upsertBoard(
  owner: TeamUser,
  input: { name: string; tagline: string | null; websiteUrl: string | null; brandColor: string; logoUrl: string | null; sections: BoardSettings["sections"] },
) {
  const existing = await firstBoard();
  return db.transaction(async (tx) => {
    let boardId: string;
    if (existing) {
      boardId = existing.id;
      await tx
        .update(schema.boards)
        .set({
          name: input.name,
          tagline: input.tagline,
          websiteUrl: input.websiteUrl,
          brandColor: input.brandColor,
          logoUrl: input.logoUrl,
          settings: { ...boardSettingsDefaults, ...existing.settings, sections: input.sections },
        })
        .where(eq(schema.boards.id, boardId));
    } else {
      const base = slugify(input.name);
      const taken = new Set((await tx.select({ slug: schema.boards.slug }).from(schema.boards)).map((b) => b.slug));
      let slug = base;
      for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;
      const [board] = await tx
        .insert(schema.boards)
        .values({
          slug,
          name: input.name,
          tagline: input.tagline,
          websiteUrl: input.websiteUrl,
          brandColor: input.brandColor,
          logoUrl: input.logoUrl,
          plan: "self",
          settings: { ...boardSettingsDefaults, sections: input.sections },
        })
        .returning({ id: schema.boards.id });
      boardId = board.id;
      await tx.insert(schema.statuses).values(DEFAULT_STATUSES.map((s, position) => ({ boardId, position, ...s })));
    }
    await tx
      .insert(schema.members)
      .values({ boardId, userId: owner.id, role: "owner" })
      .onConflictDoUpdate({ target: [schema.members.boardId, schema.members.userId], set: { role: "owner" } });
    return boardId;
  });
}

/**
 * Everything the wizard needs to render where the owner left off. No secrets: passwords and client secrets come
 * back only as "set or not".
 */
export async function setupSnapshot() {
  const unlocked = await hasSetupAccess();
  const url = appUrl();
  const base = { appUrl: url, openedHost: await openedHost(), unlocked };
  if (!unlocked) return { ...base, owner: null, board: null, email: null, extras: null, callbacks: null };

  const [owner, board, mail, ex, row] = await Promise.all([currentUser(), firstBoard(), emailConfig(), extras(), instanceRow()]);
  return {
    ...base,
    owner: owner && { name: owner.name, email: owner.email },
    board: board && {
      name: board.name,
      tagline: board.tagline,
      websiteUrl: board.websiteUrl,
      brandColor: board.brandColor,
      logoUrl: board.logoUrl,
      sections: { ...boardSettingsDefaults.sections, ...board.settings.sections },
    },
    email: {
      source: mail.source,
      skipped: row.emailSkipped,
      smtp: mail.smtp && { ...mail.smtp, password: "", hasPassword: !!mail.smtp.password },
    },
    extras: {
      github: ex.github && { clientId: ex.github.clientId, source: ex.github.source },
      google: ex.google && { clientId: ex.google.clientId, source: ex.google.source },
      gemini: ex.gemini && { source: ex.gemini.source },
    },
    /** For the GitHub and Google app settings: where they send people back to. */
    callbacks: { github: `${url}/api/auth/callback/github`, google: `${url}/api/auth/callback/google` },
  };
}

export type SetupSnapshot = Awaited<ReturnType<typeof setupSnapshot>>;
