/**
 * Runs once when the server starts.
 *
 * 1. Self-hosted images set MIGRATE_ON_START=true, so a fresh `docker compose up` (or an update) brings the
 *    database schema up to date before the first request. The cloud runs migrations as a deploy step instead, so
 *    several instances never race.
 * 2. Until setup is finished, it prints a one-time setup token to the log. The wizard asks for it, so only someone
 *    who can read this server's log can claim a fresh instance.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") await (await import("./instrumentation-node")).start();
}
