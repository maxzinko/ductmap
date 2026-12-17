import "server-only";

/**
 * Tells an uptime monitor (a Better Stack heartbeat, say) that the background jobs ran, so it alerts when they stop:
 * a GET to CRON_HEARTBEAT_URL after a run, at most once every 4.5 minutes per process. The cloud's cron runs every
 * hour, so each run pings; self-hosted, the jobs run every 15 seconds and the monitor isn't hammered.
 *
 * Never throws and never takes more than about 9 seconds: a monitor that's down or slow mustn't fail or hold up the
 * jobs. A ping that fails (no answer, or a 5xx or 429) is tried once more half a second later, as in the cloud the next
 * chance is the next hourly run and one lost ping would set the monitor off. Still failing, it's logged, and the next
 * run (or, self-hosted, the next ping five minutes later) tries again.
 */
// Just under five minutes, so a self-hosted instance (jobs every 15 s) lands one ping in each five-minute window.
export const HEARTBEAT_EVERY = 4.5 * 60_000;
/** Each try's limit; two tries and the pause between them stay under 9 seconds. */
export const HEARTBEAT_TIMEOUT = 4_000;
export const HEARTBEAT_RETRY_PAUSE = 500;
let pingedAt = 0;

/** For tests: forget the last ping. */
export const resetHeartbeat = () => {
  pingedAt = 0;
};

/** Returns whether it pinged (successfully or not). */
export async function pingHeartbeat(now = Date.now(), url = process.env.CRON_HEARTBEAT_URL): Promise<boolean> {
  if (!url || now - pingedAt < HEARTBEAT_EVERY) return false;
  // Before the request, so two runs in one process at once ping once.
  pingedAt = now;
  for (let attempt = 1; ; attempt++) {
    const failure = await ping(url);
    if (!failure) break;
    if (attempt === 2 || !failure.retry) {
      console.warn(`[ductmap] Cron heartbeat ${failure.what}.`);
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, HEARTBEAT_RETRY_PAUSE));
  }
  return true;
}

/** One GET: null when it worked, otherwise what went wrong and whether trying again could help. */
async function ping(url: string): Promise<{ what: string; retry: boolean } | null> {
  try {
    const res = await fetch(url, { method: "GET", signal: AbortSignal.timeout(HEARTBEAT_TIMEOUT), cache: "no-store" });
    // Let the connection go without reading the body.
    await res.body?.cancel().catch(() => {});
    if (res.ok) return null;
    return { what: `answered ${res.status}`, retry: res.status >= 500 || res.status === 429 };
  } catch (error) {
    // The error's message can hold the URL, and the URL holds the heartbeat's token: only its kind is logged.
    return { what: `failed (${error instanceof Error ? error.name : "error"})`, retry: true };
  }
}
