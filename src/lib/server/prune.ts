import "server-only";
import { and, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";

const DAY = 86_400_000;

/**
 * Deletes sign-in and confirmation data nobody can use any more, so the privacy policy's retention is true
 * (app/(site)/privacy/page.tsx). Run by runJobs at most every 40 minutes per process: each of the cloud's hourly runs.
 * - `verifications` (Better Auth's sign-in links and codes, OAuth state) ten minutes after they expired.
 * - `sessions` a day after they expired (the day leaves room for a clock that's slightly off).
 * - `visitor_codes` (visitors' email codes and links) once used or expired and a day old. The hourly limits in
 *   visitors.ts only look back an hour, so they never need older rows.
 * - `visitors` who never confirmed their address, a day after they asked and with no code still open: an address
 *   someone typed but never proved isn't kept (the confirmation email promises it isn't added to anything).
 * - `domain_changes` (custom domains people tried to add) a day old: the limit in domains.ts looks back an hour.
 * - `reports` (abuse reports from /report) a year after they came in.
 * - `invite_sends` two days old: the invite limit looks back a day.
 */
export async function pruneExpired(now = new Date()) {
  const dayAgo = new Date(now.getTime() - DAY);
  const [verifications, sessions, codes, domainChanges, reports, inviteSends] = await Promise.all([
    db.delete(schema.verifications).where(lt(schema.verifications.expiresAt, new Date(now.getTime() - 10 * 60_000))),
    db.delete(schema.sessions).where(lt(schema.sessions.expiresAt, dayAgo)),
    db
      .delete(schema.visitorCodes)
      .where(
        and(
          or(isNotNull(schema.visitorCodes.usedAt), lt(schema.visitorCodes.expiresAt, now)),
          lt(schema.visitorCodes.createdAt, dayAgo),
        ),
      ),
    db.delete(schema.domainChanges).where(lt(schema.domainChanges.createdAt, dayAgo)),
    db.delete(schema.reports).where(lt(schema.reports.createdAt, new Date(now.getTime() - 365 * DAY))),
    db.delete(schema.inviteSends).where(lt(schema.inviteSends.createdAt, new Date(now.getTime() - 2 * DAY))),
  ]);
  const unconfirmed = await db
    .delete(schema.visitors)
    .where(
      and(
        isNull(schema.visitors.verifiedAt),
        lt(schema.visitors.createdAt, dayAgo),
        sql`not exists (select 1 from ${schema.visitorCodes} where ${schema.visitorCodes.visitorId} = ${schema.visitors.id} and ${schema.visitorCodes.expiresAt} > ${now.toISOString()}::timestamptz)`,
      ),
    );
  return { verifications: verifications.count, sessions: sessions.count, codes: codes.count, visitors: unconfirmed.count, domainChanges: domainChanges.count, reports: reports.count, inviteSends: inviteSends.count };
}
