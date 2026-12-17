import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { backfillTrials, sweepClosures, trialJobs } from "./billing";
import { reconcileBilling } from "./billing-reconcile";
import { domainJobs, domainsOn } from "./domains";
import { pingHeartbeat } from "./heartbeat";
import { sendDigests } from "./notify";
import { deliverDue, inJobs, pruneOutbox } from "./outbox";
import { pruneExpired } from "./prune";
import { pruneDrafts } from "./signup";

/**
 * Background work, run on a timer by the self-hosted app (src/instrumentation-node.ts) or by a cron calling
 * /api/cron/jobs in the cloud. Each job must be safe to run often and from several processes at once.
 *
 * - The weekly changelog digest: from Monday 09:00 (server time), once per board and week (see `sendDigests`).
 * - Sending what's due in the outbox.
 * - Cloud, after that: subscriptions still to be closed are tried again (`sweepClosures`, first, as they move money);
 *   boards made before billing was on get their trial, a batch a run, once (`backfillTrials`, only with billing on);
 *   trials that ended go back to Free, owners hear three days before, and subscriptions the webhook went quiet about
 *   are checked with Stripe (see `trialJobs`; its reminder emails go out at the end of the run); and a few boards are
 *   compared with Stripe, each once a day (`reconcileBilling`). Each stops after 15 or 20 seconds.
 * - Cloud, last: custom domains (see `domainJobs`): boards off Pro lose theirs, unproven ones expire after a week,
 *   let-go ones come off Vercel, and the ones due are checked (on each run while waiting for DNS, every few
 *   hours once live). The last 15 seconds of the budget are kept for them (when they're on), so a long email backlog
 *   or a slow Stripe never starves them. Every Vercel, DNS and HTTPS call ends within what's left of the budget (25
 *   seconds at most), and no domain's check starts with less than 10 seconds left.
 * - No new work starts after `budgetMs` (40 seconds), so a run ends within the cron route's `maxDuration` (60): what's
 *   left goes on the next run. Each job is safe to be cut off, too: billing writes its decisions down first.
 * - Pruning old outbox rows (see `pruneOutbox`), sign-up drafts past their day, and expired sign-in links, codes and
 *   sessions (see `pruneExpired`), at most every 40 minutes per process (each hourly run in the cloud).
 * - With CRON_HEARTBEAT_URL set, a ping to it at the end, at most every five minutes (see `pingHeartbeat`), so an
 *   uptime monitor notices when the jobs stop running. It never fails the run and gives up within about 9 seconds.
 *
 * `now` is for tests: it moves the digest's clock.
 */
let prunedAt = 0;
export const JOBS_BUDGET = 40_000;
/** The end of the budget kept for custom domains. */
const DOMAIN_SLICE = 15_000;

const quietly = (what: string) => (error: unknown) => {
  console.error(`[ductmap] ${what} failed:`, error instanceof Error ? error.message : error);
  return 0;
};

export async function runJobs(now = new Date(), budgetMs = JOBS_BUDGET) {
  // Email the jobs queue (trial reminders, alerts) isn't nudged one by one (outbox.ts): it's sent at the end.
  return inJobs.run(true, () => run(now, budgetMs));
}

async function run(now: Date, budgetMs: number) {
  // A database that doesn't answer: nothing can run, the cleanup isn't marked done, and the heartbeat stays quiet so
  // the monitor alerts (CRON_HEARTBEAT_URL, docs/configuration.md).
  if (!(await databaseUp())) {
    console.error("[ductmap] Background jobs skipped: the database didn't answer.");
    return { digests: 0, backfilled: 0, trials: { expired: 0, repaired: 0, reminded: 0 }, closed: 0, reconciled: 0, domains: { checked: 0, released: 0, dropped: 0, expired: 0 }, sent: 0, pruned: 0, drafts: 0, expired: 0 };
  }
  const end = Date.now() + budgetMs;
  const left = (max: number) => Math.max(0, Math.min(max, end - Date.now()));
  // What the jobs before the domains may use: the budget less the domains' slice.
  const reserve = domainsOn() ? DOMAIN_SLICE : 0;
  const before = (max: number) => Math.max(0, Math.min(max, end - reserve - Date.now()));
  let digests = 0;
  try {
    digests = await sendDigests(now);
  } catch (error) {
    // Don't hold up the rest of the outbox; the digest tries again on the next run.
    console.error("[ductmap] Weekly digest failed:", error instanceof Error ? error.message : error);
  }
  // At most 30 seconds of sending, and a failure (the database, say) doesn't stop the jobs after it.
  const sent = await deliverDue(200, before(30_000)).catch(quietly("Sending email"));
  // After the outbox, so a slow Stripe in the billing checks never holds up email.
  const closed = await sweepClosures(now, before(20_000)).catch(quietly("Closing subscriptions"));
  const backfilled = await backfillTrials(now, Date.now() + before(10_000)).catch(quietly("Starting trials"));
  const trials = await trialJobs(now, Date.now() + before(15_000)).catch((error) => {
    console.error("[ductmap] Trial check failed:", error instanceof Error ? error.message : error);
    return { expired: 0, repaired: 0, reminded: 0 };
  });
  const reconciled = await reconcileBilling(now, before(20_000)).catch(quietly("The daily billing check"));
  const domains = await domainJobs(now, Date.now() + left(25_000)).catch((error) => {
    console.error("[ductmap] Domain checks failed:", error instanceof Error ? error.message : error);
    return { checked: 0, released: 0, dropped: 0, expired: 0 };
  });
  let pruned = 0;
  let drafts = 0;
  let expired = 0;
  // On every one of the cloud's hourly runs (40 minutes, so a run a moment early isn't skipped), so expired sign-in
  // links go "within two hours" (Privacy: ten minutes past expiry, then the next run).
  if (now.getTime() - prunedAt > 40 * 60_000) {
    prunedAt = now.getTime();
    [pruned, drafts, expired] = await Promise.all([
      pruneOutbox(now).catch(quietly("Outbox cleanup")),
      pruneDrafts(now).catch(quietly("Draft cleanup")),
      pruneExpired(now)
        .then((n) => n.verifications + n.sessions + n.codes)
        .catch(quietly("Sign-in cleanup")),
    ]);
  }
  // What the jobs above queued (trial reminders, alerts, domain emails), with what's left of the budget.
  const sentAfter = await deliverDue(100, left(10_000)).catch(quietly("Sending email"));
  // Last, after the work: it says the jobs ran. Never throws, and gives up within about 9 seconds. Only when the database
  // answers: every job above swallows its errors, and in the cloud this heartbeat is the database's uptime check
  // (CRON_HEARTBEAT_URL), so a database that's down must make it go quiet.
  if (await databaseUp()) await pingHeartbeat().catch(() => false);
  return { digests, backfilled, trials, closed, reconciled, domains, sent: sent + sentAfter, pruned, drafts, expired };
}

async function databaseUp() {
  try {
    await db.execute(sql`select 1`);
    return true;
  } catch {
    return false;
  }
}
