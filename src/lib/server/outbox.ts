import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { and, eq, isNotNull, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import { after } from "next/server";
import { db, schema } from "@/db";
import { emailConfig, mode } from "./instance";
import { deliver, describeSmtpError, sendMail, type Mail } from "./mail";

/**
 * The outbox: every email to visitors goes through here.
 *
 * - `enqueue()` stores the email with a time to send it. Emails that follow an admin decision wait `UNDO_WINDOW`,
 *   so the snackbar's Undo can `cancelGroup()` them before anyone is emailed.
 * - `deliverDue()` sends what’s due, one email at a time. Rows are claimed with `FOR UPDATE SKIP LOCKED`, so several
 *   app processes (the cloud) never send the same email twice. A failure is retried with backoff, 6 tries in all.
 * - Self-hosted: `startOutboxWorker()` runs it every 15 seconds inside the app (src/instrumentation-node.ts).
 *   Cloud: a cron calls /api/cron/jobs every 15 minutes (vercel.json; rarer runs let the database sleep), and an email
 *   due within two minutes is sent by the request that queued it (`nudge`), so "a minute later" stays true.
 *
 * Without an SMTP server, due emails are printed to the server log (like sign-in links) and count as sent.
 * A suspended board's emails to its visitors (boards.suspended_at) are cancelled instead of sent; its team still gets
 * theirs (trial, custom domain).
 */

export const UNDO_WINDOW = 60_000;
const MAX_ATTEMPTS = 6;

export type Outgoing = Omit<Mail, "to"> & {
  to: string;
  kind: string;
  boardId?: string | null;
  visitorId?: string | null;
  group?: string | null;
  /** Milliseconds to wait. Defaults to 0 (next worker run). */
  delay?: number;
  /**
   * What the email is about ("item:<id>", "request:<id>", "post:<id>"), kept with the row (never sent) so later
   * decisions can tell who already heard, e.g. "Your idea shipped" goes once per item.
   */
  about?: string[];
};

type Stored = { headers: Record<string, string>; fromName?: string; replyTo?: string };

/** Stores emails to send. Pass a transaction as `tx` to queue them atomically with other writes. */
export async function enqueue(mails: Outgoing | Outgoing[], tx: Pick<typeof db, "insert"> = db) {
  const list = Array.isArray(mails) ? mails : [mails];
  if (!list.length) return 0;
  const now = Date.now();
  for (let i = 0; i < list.length; i += 500) {
    await tx.insert(schema.outbox).values(
      list.slice(i, i + 500).map((m) => ({
        boardId: m.boardId ?? null,
        kind: m.kind,
        to: m.to,
        visitorId: m.visitorId ?? null,
        subject: m.subject,
        html: m.html,
        text: m.text,
        headers: {
          ...m.headers,
          ...(m.fromName && { "x-ductmap-from-name": m.fromName }),
          ...(m.replyTo && { "x-ductmap-reply-to": m.replyTo }),
          ...(m.about?.length && { [ABOUT]: ` ${m.about.join(" ")} ` }),
        },
        group: m.group ?? null,
        sendAfter: new Date(now + (m.delay ?? 0)),
      })),
    );
  }
  // Once the rows are in: an insert that failed schedules nothing. (A transaction that rolls back later leaves the
  // nudge nothing to send.)
  nudge(Math.min(...list.map((m) => m.delay ?? 0)));
  return list.length;
}

/** The longest a request waits after its response to send what it queued; anything later is the cron's. */
const NUDGE_WITHIN = 2 * 60_000;
/** This process's nudges send one after another, so a burst of emails isn't sent in parallel. */
let sending: Promise<unknown> = Promise.resolve();
/** Set while the background jobs run: they send what's due themselves, at the end of the run (jobs.ts). */
export const inJobs = new AsyncLocalStorage<true>();

/**
 * Cloud: once the response has gone, waits until the email is due (and a moment for the queuing transaction to
 * commit), then sends what's due. Undo still works: a cancelled email isn't due. Several nudges and the cron can't
 * send one email twice (deliverDue claims rows with SKIP LOCKED). Each nudge sends in turn after the ones before it in
 * this process; one that finds its email already sent by another just finds nothing due. Outside a request (a script,
 * a test) `after` throws and the cron sends it.
 */
function nudge(delay: number) {
  if (mode() !== "cloud" || delay > NUDGE_WITHIN || inJobs.getStore()) return;
  const at = Date.now() + Math.max(0, delay) + 2_000;
  try {
    after(async () => {
      await new Promise((resolve) => setTimeout(resolve, Math.max(0, at - Date.now())));
      const turn = sending.then(() =>
        deliverDue(50, 15_000).catch((error) => console.error("[ductmap] Sending queued email failed:", error instanceof Error ? error.message : error)),
      );
      sending = turn;
      await turn;
    });
  } catch {
    // Not in a request: the next cron run sends it.
  }
}

/** Cancels every unsent email of a group (an Undo). Returns how many were stopped. */
export async function cancelGroup(boardId: string, group: string) {
  const rows = await db
    .update(schema.outbox)
    .set({ cancelledAt: new Date() })
    // Scoped to the board, so a group key from one board can never stop another board's email.
    .where(and(eq(schema.outbox.boardId, boardId), eq(schema.outbox.group, group), isNull(schema.outbox.sentAt), isNull(schema.outbox.cancelledAt)))
    .returning({ id: schema.outbox.id });
  return rows.length;
}

/** Whether the operator suspended the board (scripts/suspend-board.mts): it emails no visitor until that's undone. */
async function suspended(boardId: string) {
  const board = await db.query.boards.findFirst({ columns: { suspendedAt: true }, where: eq(schema.boards.id, boardId) });
  return !!board?.suspendedAt;
}

/** The private header that holds `about` (space-padded, so `like '% item:<id> %'` finds one ref). */
export const ABOUT = "x-ductmap-about";

/**
 * Cancels every unsent email of a board about any of `refs` ("request:<id>"), whichever decision queued it: what's
 * about something deleted has nothing left to say. `keep` spares the ones also about a ref starting with it: deleting
 * a request leaves "It's on the roadmap" (about its item too, `keep: "item:"`), since the item stays. Pass a
 * transaction as `tx` to cancel atomically with the delete. Returns how many were stopped.
 */
export async function cancelAbout(boardId: string, refs: string[], opts: { keep?: string; tx?: Pick<typeof db, "update"> } = {}) {
  if (!refs.length) return 0;
  // strpos, not like: a ref is matched as it is, with no wildcards to escape.
  const about = sql`coalesce(${schema.outbox.headers}->>${ABOUT}, '')`;
  const rows = await (opts.tx ?? db)
    .update(schema.outbox)
    .set({ cancelledAt: new Date() })
    .where(
      and(
        eq(schema.outbox.boardId, boardId),
        isNull(schema.outbox.sentAt),
        isNull(schema.outbox.cancelledAt),
        or(...refs.map((ref) => sql`strpos(${about}, ${` ${ref} `}) > 0`)),
        opts.keep ? sql`strpos(${about}, ${` ${opts.keep}`}) = 0` : undefined,
      ),
    )
    .returning({ id: schema.outbox.id });
  return rows.length;
}

/** Splits the stored headers back into Mail fields (the sender name and reply-to ride along as private headers). */
function unpack(headers: Record<string, string>): Stored {
  const { "x-ductmap-from-name": fromName, "x-ductmap-reply-to": replyTo, [ABOUT]: _about, ...rest } = headers;
  void _about;
  return { headers: rest, fromName, replyTo };
}

const backoff = (attempts: number) => Math.min(60 * 60_000, 30_000 * 2 ** attempts);

/**
 * Sends due emails, one claimed row at a time. Claiming one row (not a batch) keeps each claim's 10-minute hold far
 * longer than one send can take (about 40 s at worst with SMTP timeouts, plus up to 26 s recording it as sent), so a slow server can't outlast a claim and
 * have another process send the same email again. Returns how many went out; stops after `max` per call, or once
 * `budgetMs` has passed (an email already started still finishes).
 */
export async function deliverDue(max = 200, budgetMs = Infinity): Promise<number> {
  const { smtp } = await emailConfig();
  const stopAt = Date.now() + budgetMs;
  let sent = 0;
  // Stops starting new sends once the time budget is spent; what's left goes on the next run.
  for (let n = 0; n < max && Date.now() < stopAt; n++) {
    const [row] = await db.transaction(async (tx) => {
      const due = await tx
        .select()
        .from(schema.outbox)
        .where(and(isNull(schema.outbox.sentAt), isNull(schema.outbox.cancelledAt), lte(schema.outbox.sendAfter, new Date())))
        .orderBy(schema.outbox.sendAfter)
        .limit(1)
        .for("update", { skipLocked: true });
      if (!due.length) return [];
      // Hold it while we send; a crash mid-send means it's retried after the hold rather than lost.
      await tx.update(schema.outbox).set({ sendAfter: sql`now() + interval '10 minutes'` }).where(eq(schema.outbox.id, due[0].id));
      return due;
    });
    if (!row) return sent;

    const { headers, fromName, replyTo } = unpack(row.headers);
    const messageId = `<${row.id}@${mailDomain(smtp?.from)}>`;
    const mail: Mail = { to: row.to, subject: row.subject, html: row.html, text: row.text, headers, fromName, replyTo, messageId };
    const stillOurs = and(eq(schema.outbox.id, row.id), isNull(schema.outbox.sentAt));
    try {
      // An Undo can land between the claim and the send: check once more right before sending.
      const live = await db.query.outbox.findFirst({ columns: { cancelledAt: true }, where: eq(schema.outbox.id, row.id) });
      if (live?.cancelledAt) continue;
      if (row.boardId && row.visitorId && (await suspended(row.boardId))) {
        await db.update(schema.outbox).set({ cancelledAt: new Date(), lastError: "Board suspended" }).where(stillOurs);
        continue;
      }
      if (smtp) await deliver(smtp, mail);
      else await sendMail(mail); // no SMTP: prints to the log
    } catch (error) {
      const attempts = row.attempts + 1;
      const reason = describeSmtpError(error).reply.slice(0, 500);
      console.error(`[ductmap] Email to ${row.to} failed (try ${attempts} of ${MAX_ATTEMPTS}): ${reason}`);
      await db
        .update(schema.outbox)
        .set({
          attempts,
          lastError: reason,
          ...(attempts >= MAX_ATTEMPTS ? { cancelledAt: new Date() } : { sendAfter: new Date(Date.now() + backoff(attempts)) }),
        })
        .where(and(stillOurs, isNull(schema.outbox.cancelledAt)));
      continue;
    }
    // It went out. Recording that can fail (the database restarting, say); if it never lands, the row is sent again
    // after its hold, so keep trying for a while. A resend carries the same Message-ID, which many inboxes fold
    // into the first copy. Sending and recording can't be one step, so this is as close to "exactly once" as SMTP gets.
    if (await markSent(row.id)) sent++;
  }
  return sent;
}

const SENT_RETRIES = [0, 1_000, 5_000, 20_000];

async function markSent(id: string): Promise<boolean> {
  for (const wait of SENT_RETRIES) {
    if (wait) await new Promise((r) => setTimeout(r, wait));
    try {
      await db
        .update(schema.outbox)
        .set({ sentAt: new Date(), lastError: null })
        .where(and(eq(schema.outbox.id, id), isNull(schema.outbox.sentAt)));
      return true;
    } catch (error) {
      console.error(`[ductmap] Sent email ${id} but couldn't record it yet:`, error instanceof Error ? error.message : error);
    }
  }
  console.error(`[ductmap] Email ${id} may be sent again after its hold: recording it as sent kept failing.`);
  return false;
}

/** The domain for Message-IDs: the From address's, so they look like the sender's own. */
export function mailDomain(from: string | undefined) {
  const m = /@([A-Za-z0-9.-]+)>?\s*$/.exec(from ?? "");
  return m ? m[1].toLowerCase() : "ductmap.invalid";
}

/** How long sent email keeps its body, and cancelled email is kept at all. */
export const KEEP_DAYS = 30;

/**
 * Keeps the outbox small. Cancelled and given-up email older than KEEP_DAYS is deleted. Sent email keeps its row
 * (who was told about what, so nobody hears the same news twice) but loses its body. Returns rows touched.
 */
export async function pruneOutbox(now = new Date()): Promise<number> {
  const before = new Date(now.getTime() - KEEP_DAYS * 86_400_000);
  // No RETURNING: the first run on an old install may touch many rows, and only the count is needed.
  const gone = await db.delete(schema.outbox).where(and(isNotNull(schema.outbox.cancelledAt), lt(schema.outbox.cancelledAt, before)));
  const emptied = await db
    .update(schema.outbox)
    .set({ html: "", text: "" })
    .where(and(isNotNull(schema.outbox.sentAt), lt(schema.outbox.sentAt, before), ne(schema.outbox.text, "")));
  return gone.count + emptied.count;
}
