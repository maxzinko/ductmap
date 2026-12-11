import "server-only";
import { and, count, eq, gt, lte, sql } from "drizzle-orm";
import * as z from "zod";
import { db, schema } from "@/db";
import { findBoard } from "@/lib/board";
import { reportedHost, reportReasons } from "@/lib/report";
import { alertEmail } from "./billing";
import { reportEmail } from "./emails";
import { LIMITS } from "./limits";
import { boardOrigin } from "./notify";
import { enqueue } from "./outbox";

/**
 * Abuse reports (cloud only): someone on a board's page presses "Report" in the footer, says what's wrong on
 * /report, and it lands here. Each one is stored (the `reports` table, kept a year) and emailed to the operator
 * (BILLING_ALERT_EMAIL, or the contact address), who suspends the board with scripts/suspend-board.mts if it holds up.
 */

export class ReportError extends Error {
  constructor(
    message: string,
    readonly field?: "url" | "reason" | "details" | "email",
  ) {
    super(message);
  }
}

export const reportInput = z.object({
  // Control and direction characters out, so the address can't fake extra lines in the operator's email.
  url: z
    .string()
    .transform((s) => s.replace(/[\p{Cc}\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/gu, "").trim())
    .pipe(z.string().min(1, "Paste the page’s address.").max(500, "That address is too long.")),
  reason: z.enum(reportReasons, "Pick what’s wrong."),
  details: z.string().trim().max(2000, "Keep it under 2,000 characters."),
  email: z.string().trim().pipe(z.union([z.literal(""), z.email("That doesn’t look like an email address.").max(254)])),
});

/** Stores a report and emails the operator. Throws ReportError with a sentence to show. */
export async function fileReport(input: { url: string; reason: string; details: string; email: string }, now = new Date()) {
  const parsed = reportInput.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new ReportError(issue.message, issue.path[0] as ReportError["field"]);
  }
  const r = parsed.data;
  const host = reportedHost(r.url);
  if (!host) throw new ReportError("That doesn’t look like a web address. Paste the page’s address, like name.ductmap.app.", "url");

  const board = await findBoard(host);
  const owners = board
    ? await db
        .select({ email: schema.users.email })
        .from(schema.members)
        .innerJoin(schema.users, eq(schema.users.id, schema.members.userId))
        .where(and(eq(schema.members.boardId, board.id), eq(schema.members.role, "owner")))
    : [];

  await db.transaction(async (tx) => {
    // Counted under one lock, so a burst can't all read the same number. Past the email ceiling a report is still
    // stored, just not emailed: a flood of junk can't bury the inbox, and it can't stop real reports being kept either
    // (look in the reports table). Only far past it does the form ask people to try later.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('ductmap:reports'))`);
    const [recent] = await tx
      .select({ n: count() })
      .from(schema.reports)
      .where(and(gt(schema.reports.createdAt, new Date(now.getTime() - 3600_000)), lte(schema.reports.createdAt, now)));
    const n = recent?.n ?? 0;
    if (n >= LIMITS.reportsPerHour) throw new ReportError("We’re getting a lot of reports right now. Try again in an hour.");
    await tx.insert(schema.reports).values({
      boardId: board?.id ?? null,
      url: r.url,
      reason: r.reason,
      details: r.details,
      email: r.email || null,
      createdAt: now,
    });
    if (n >= LIMITS.reportsEmailedPerHour) return;
    // No boardId on the email: a suspended board's emails are cancelled, and this one is about it, not from it.
    await enqueue(
      {
        ...reportEmail({
          url: r.url,
          reason: r.reason,
          details: r.details,
          email: r.email || null,
          board: board && {
            name: board.name,
            slug: board.slug,
            address: boardOrigin(board),
            plan: board.plan,
            owners: owners.map((o) => o.email),
            suspended: !!board.suspendedAt,
          },
        }),
        to: alertEmail(),
        kind: "report",
      },
      tx,
    );
  });
}
