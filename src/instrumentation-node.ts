/**
 * Node.js startup work, loaded by src/instrumentation.ts. Kept apart so the Edge build never sees node:crypto.
 *
 * 1. Self-hosted images set MIGRATE_ON_START=true, so a fresh `docker compose up` (or an update) brings the
 *    database schema up to date before the first request. The cloud runs migrations as a deploy step instead, so
 *    several instances never race.
 * 2. Until setup is finished, it prints a one-time setup token to the log. The wizard asks for it, so only someone
 *    who can read this server's log can claim a fresh instance.
 */
export async function start() {
  if (process.env.MIGRATE_ON_START === "true") {
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const { migrate } = await import("drizzle-orm/postgres-js/migrator");
    const { default: postgres } = await import("postgres");

    const client = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
    try {
      await migrate(drizzle(client), { migrationsFolder: process.env.MIGRATIONS_DIR ?? "./drizzle" });
      console.log("[ductmap] Database is up to date.");
    } finally {
      await client.end();
    }
  }

  if (process.env.DUCTMAP_MODE === "cloud") return; // the cloud runs jobs from a cron (/api/cron/jobs)

  // Send queued email and run scheduled jobs from inside the app. Not during `next build`.
  if (process.env.NEXT_PHASE !== "phase-production-build") (await import("./lib/server/worker")).startWorker();

  try {
    await printSetupToken();
  } catch (error) {
    // Usually the database isn't reachable yet. The wizard's server check will say so; try again on next start.
    console.warn("[ductmap] Couldn't prepare the setup token:", error instanceof Error ? error.message : error);
  }
}

async function printSetupToken() {
  const { createHash, randomBytes } = await import("node:crypto");
  const { db, schema } = await import("./db");
  const { newToken, setupBanner } = await import("./lib/setup-token-format");

  const row = await db.query.instance.findFirst();
  if (row?.setupCompletedAt) return;

  const token = newToken();
  const setupTokenHash = createHash("sha256").update(token).digest("hex");
  await db
    .insert(schema.instance)
    .values({ id: 1, authSecret: randomBytes(32).toString("base64url"), setupTokenHash })
    .onConflictDoUpdate({ target: schema.instance.id, set: { setupTokenHash } });

  const url = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/+$/, "");
  console.log(setupBanner(token, url));
}
