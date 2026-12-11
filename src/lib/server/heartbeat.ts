import "server-only";

/**
 * Tells an uptime monitor (a Better Stack heartbeat, say) that the background jobs ran, so it alerts when they stop:
 * a GET to CRON_HEARTBEAT_URL after a run, at most once every 4.5 minutes per process. The cloud's cron runs every
 * 15 minutes, so each run pings; self-hosted, the jobs run every 15 seconds and the monitor isn't hammered.
 *
 * Never throws and never takes more than `HEARTBEAT_TIMEOUT`: a monitor that's down or slow mustn't fail or hold up
 * the jobs. A failed ping is logged and tried again five minutes later, like any other.
 */
// Just under five minutes, so a self-hosted instance (jobs every 15 s) lands one ping in each five-minute window.
export const HEARTBEAT_EVERY = 4.5 * 60_000;
export const HEARTBEAT_TIMEOUT = 5_000;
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
  try {
    const res = await fetch(url, { method: "GET", signal: AbortSignal.timeout(HEARTBEAT_TIMEOUT), cache: "no-store" });
    // Let the connection go without reading the body.
    await res.body?.cancel().catch(() => {});
    if (!res.ok) console.warn(`[ductmap] Cron heartbeat answered ${res.status}.`);
  } catch (error) {
    // The error's message can hold the URL, and the URL holds the heartbeat's token: only its kind is logged.
    console.warn(`[ductmap] Cron heartbeat failed (${error instanceof Error ? error.name : "error"}).`);
  }
  return true;
}
