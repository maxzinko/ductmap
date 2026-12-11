// The cloud's build on Vercel (package.json "vercel-build", which Vercel runs instead of "build").
//
// Production deploys bring the database schema up to date first, then build. A failed migration fails the deploy,
// so the old version keeps serving. Previews don't migrate: they share no guarantee of having their own database,
// and a preview must never change production's schema. Migrations have to stay backwards compatible (add, then
// remove in a later release), because the old version serves until the new one is live.
import { execSync } from "node:child_process";

// Only production builds of main migrate. A branch deployed to production by hand mustn't change the schema.
const branch = process.env.VERCEL_GIT_COMMIT_REF;
if (process.env.VERCEL_ENV === "production" && (!branch || branch === "main")) {
  const { drizzle } = await import("drizzle-orm/postgres-js");
  const { migrate } = await import("drizzle-orm/postgres-js/migrator");
  const { default: postgres } = await import("postgres");
  // A direct connection, not the pooler: the session lock below has to stay on one connection.
  const url = process.env.DATABASE_URL_UNPOOLED;
  if (!url) throw new Error("DATABASE_URL_UNPOOLED isn't set for production (Neon's integration sets it).");
  const client = postgres(url, { max: 1, onnotice: () => {} });
  try {
    // Two deploys at once would both apply the same migration; the second waits here instead.
    await client`select pg_advisory_lock(hashtext('ductmap:migrations'))`;
    await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
    console.log("[ductmap] Database is up to date.");
  } finally {
    await client.end();
  }
} else if (process.env.VERCEL_ENV === "production") {
  // Building it anyway would put code live without its migrations. Merge to main instead.
  throw new Error(`Production builds come from main only, not ${branch}.`);
} else {
  console.log(`[ductmap] Not migrating: ${process.env.VERCEL_ENV ?? "local"} build of ${branch ?? "unknown branch"}.`);
}

execSync("next build", { stdio: "inherit" });
