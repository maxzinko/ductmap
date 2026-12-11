import { connection } from "next/server";
import { sql } from "drizzle-orm";
import { db } from "@/db";

/**
 * Liveness and database check for Docker healthchecks and uptime monitors. `app` marks the answer as Ductmap's: a
 * custom domain's HTTPS check (src/lib/server/vercel.ts `probeHealth`) looks for it.
 */
export async function GET() {
  await connection();
  try {
    await db.execute(sql`select 1`);
    return Response.json({ ok: true, db: "up", app: "ductmap" });
  } catch {
    return Response.json({ ok: false, db: "down", app: "ductmap" }, { status: 503 });
  }
}
