import { timingSafeEqual } from "node:crypto";
import { connection } from "next/server";
import { runJobs } from "@/lib/server/jobs";

/**
 * Runs the background jobs once. For the cloud, where a cron calls it with `Authorization: Bearer <CRON_SECRET>`.
 * Self-hosted instances run the same jobs on a timer inside the app and don't need this (it's off without
 * CRON_SECRET).
 *
 * Every 15 minutes (vercel.json): rarer runs let Neon's compute sleep in between, which keeps the free plan's hours.
 * Email due sooner is sent by the request that queued it (outbox.ts `nudge`). At most a minute a run. `runJobs` starts no new work after 40 seconds (`JOBS_BUDGET`), so a
 * slow Stripe or mail server leaves the rest to the next run instead of the platform cutting it off.
 */
export const maxDuration = 60;

export async function GET(request: Request) {
  await connection();
  const secret = process.env.CRON_SECRET;
  const given = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const ok = !!secret && given.length === secret.length && timingSafeEqual(Buffer.from(given), Buffer.from(secret));
  if (!ok) return new Response("Not found", { status: 404 });
  return Response.json(await runJobs());
}
