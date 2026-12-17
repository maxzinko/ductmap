import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const url = process.env.DATABASE_URL ?? "postgres://ductmap:ductmap@localhost:5442/ductmap";

// Behind a transaction pooler (Neon's "-pooler" address, PgBouncer) a connection can change between statements,
// so prepared statements are off there. Every lock the app takes is transaction-scoped, which poolers keep.
const pooled = url.includes("-pooler.") || process.env.DATABASE_POOLED === "true";

// One pool per process. In dev, hot reloads would open a new pool on every edit, so keep it on globalThis.
const g = globalThis as unknown as { __ductmapSql?: ReturnType<typeof postgres> };
// On Vercel without a pooler each function instance (and the proxy) has its own pool straight to Postgres, so keep it
// small: a burst queues for a moment instead of using up the server's connections (the app's role may hold 80).
// A query that waits over 15 seconds for a connection fails instead of hanging, so a stuck pool turns into an error.
// Idle connections close after 2 minutes; the server drops a session idle for 5 anyway, which catches instances that
// were frozen or torn down.
const max = pooled || process.env.VERCEL ? 5 : 10;
const client = g.__ductmapSql ?? postgres(url, { max, prepare: !pooled, idle_timeout: 120, queue_timeout: 15 });
if (process.env.NODE_ENV !== "production") g.__ductmapSql = client;

export const db = drizzle(client, { schema, casing: "snake_case" });
export { schema };
export type DB = typeof db;
