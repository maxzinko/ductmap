import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const url = process.env.DATABASE_URL ?? "postgres://ductmap:ductmap@localhost:5442/ductmap";

// Behind a transaction pooler (Neon's "-pooler" address, PgBouncer) a connection can change between statements,
// so prepared statements are off there. Every lock the app takes is transaction-scoped, which poolers keep.
const pooled = url.includes("-pooler.") || process.env.DATABASE_POOLED === "true";

// One pool per process. In dev, hot reloads would open a new pool on every edit, so keep it on globalThis.
const g = globalThis as unknown as { __ductmapSql?: ReturnType<typeof postgres> };
const client = g.__ductmapSql ?? postgres(url, { max: pooled ? 5 : 10, prepare: !pooled });
if (process.env.NODE_ENV !== "production") g.__ductmapSql = client;

export const db = drizzle(client, { schema, casing: "snake_case" });
export { schema };
export type DB = typeof db;
