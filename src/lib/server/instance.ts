import "server-only";
import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { EmailSettings, ExtrasSettings } from "@/db/schema";
import { decrypt, encrypt, randomSecret } from "./secrets";

/**
 * Settings for the running instance: where it lives, how it signs sessions, how it sends email, which sign-in
 * providers are on. Each value comes from an environment variable when one is set, otherwise from the `instance`
 * row the setup wizard fills in. `source` tells the UI which, so it can show "set in the environment" instead of a
 * form field.
 */

export type Source = "env" | "db";
export type Mode = "self" | "cloud";

export const mode = (): Mode => (process.env.DUCTMAP_MODE === "cloud" ? "cloud" : "self");

/** The address people use, without a trailing slash. Links in emails and OAuth callbacks are built from it. */
export const appUrl = () => (process.env.APP_URL ?? "http://localhost:3000").replace(/\/+$/, "");

type Row = typeof schema.instance.$inferSelect;

// The row changes only through updateInstance(), in this process, so a short in-memory copy is safe and saves a
// query on every sign-in request. Several app processes (cloud) read env settings, which don't change at runtime.
let cached: { row: Row; at: number } | null = null;
const TTL = 30_000;

export async function instanceRow(): Promise<Row> {
  if (cached && Date.now() - cached.at < TTL) return cached.row;
  let row = await db.query.instance.findFirst();
  if (!row) {
    await db.insert(schema.instance).values({ id: 1, authSecret: randomSecret() }).onConflictDoNothing();
    row = (await db.query.instance.findFirst())!;
  }
  cached = { row, at: Date.now() };
  return row;
}

export async function updateInstance(patch: Partial<Omit<Row, "id">>) {
  await instanceRow();
  await db.update(schema.instance).set(patch).where(eq(schema.instance.id, 1));
  cached = null;
}

export async function authSecret(): Promise<{ value: string; source: Source }> {
  if (process.env.AUTH_SECRET) return { value: process.env.AUTH_SECRET, source: "env" };
  return { value: (await instanceRow()).authSecret, source: "db" };
}

/* ---------- Email ---------- */

export type Smtp = Omit<EmailSettings, "provider"> & { provider: EmailSettings["provider"] };

/** SMTP_URL=smtp://user:pass@host:587 (STARTTLS) or smtps://user:pass@host:465 (TLS), plus EMAIL_FROM. */
function smtpFromEnv(): Smtp | null {
  const raw = process.env.SMTP_URL;
  if (!raw) return null;
  const u = new URL(raw);
  const tls = u.protocol === "smtps:";
  return {
    provider: "other",
    host: u.hostname,
    port: Number(u.port) || (tls ? 465 : 587),
    security: tls ? "tls" : u.searchParams.get("secure") === "false" ? "none" : "starttls",
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    from: process.env.EMAIL_FROM || `Ductmap <noreply@${new URL(appUrl()).hostname}>`,
  };
}

export async function emailConfig(): Promise<{ smtp: Smtp | null; source: Source | null; skipped: boolean }> {
  const env = smtpFromEnv();
  if (env) return { smtp: env, source: "env", skipped: false };
  const row = await instanceRow();
  if (!row.email) return { smtp: null, source: null, skipped: row.emailSkipped };
  const secret = (await authSecret()).value;
  return { smtp: { ...row.email, password: decrypt(row.email.password, secret) ?? "" }, source: "db", skipped: false };
}

export async function saveEmail(smtp: Smtp | null, opts: { skipped?: boolean } = {}) {
  const secret = (await authSecret()).value;
  await updateInstance({
    email: smtp ? { ...smtp, password: encrypt(smtp.password, secret) } : null,
    emailSkipped: opts.skipped ?? false,
  });
}

/* ---------- Sign-in providers and AI ---------- */

export type OAuthApp = { clientId: string; clientSecret: string; source: Source };
export type Extras = { github: OAuthApp | null; google: OAuthApp | null; gemini: { key: string; source: Source } | null };

function oauthFromEnv(prefix: "GITHUB" | "GOOGLE"): OAuthApp | null {
  const clientId = process.env[`${prefix}_CLIENT_ID`];
  const clientSecret = process.env[`${prefix}_CLIENT_SECRET`];
  return clientId && clientSecret ? { clientId, clientSecret, source: "env" } : null;
}

export async function extras(): Promise<Extras> {
  const row = await instanceRow();
  const secret = (await authSecret()).value;
  const open = (v?: { clientId: string; clientSecret: string }): OAuthApp | null => {
    const clientSecret = v && decrypt(v.clientSecret, secret);
    return v && clientSecret ? { clientId: v.clientId, clientSecret, source: "db" } : null;
  };
  const storedKey = row.extras.geminiKey && decrypt(row.extras.geminiKey, secret);
  return {
    github: oauthFromEnv("GITHUB") ?? open(row.extras.github),
    google: oauthFromEnv("GOOGLE") ?? open(row.extras.google),
    gemini: process.env.GEMINI_API_KEY
      ? { key: process.env.GEMINI_API_KEY, source: "env" }
      : storedKey
        ? { key: storedKey, source: "db" }
        : null,
  };
}

/** Saves what the extras step changed. `null` removes a value; `undefined` leaves it as it is. */
export async function saveExtras(patch: {
  github?: { clientId: string; clientSecret: string } | null;
  google?: { clientId: string; clientSecret: string } | null;
  geminiKey?: string | null;
}) {
  const row = await instanceRow();
  const secret = (await authSecret()).value;
  const next: ExtrasSettings = { ...row.extras };
  for (const p of ["github", "google"] as const) {
    const v = patch[p];
    if (v === null) delete next[p];
    else if (v) next[p] = { clientId: v.clientId, clientSecret: encrypt(v.clientSecret, secret) };
  }
  if (patch.geminiKey === null) delete next.geminiKey;
  else if (patch.geminiKey) next.geminiKey = encrypt(patch.geminiKey, secret);
  await updateInstance({ extras: next });
}

/* ---------- Setup ---------- */

/** Whether the first-run wizard still needs to run. Cloud boards are created through sign-up instead. */
export async function setupPending(): Promise<boolean> {
  if (mode() === "cloud") return false;
  return !(await instanceRow()).setupCompletedAt;
}

/**
 * Display name for emails and the sign-in page: the first board's name, or "Ductmap" before there is one. The cloud
 * holds everyone's boards, so there it's always "Ductmap".
 */
export async function instanceName(): Promise<string> {
  if (mode() === "cloud") return "Ductmap";
  const [first] = await db
    .select({ name: schema.boards.name })
    .from(schema.boards)
    .orderBy(schema.boards.createdAt)
    .limit(1);
  return first?.name ?? "Ductmap";
}

export const countMigrations = async () =>
  Number(
    (
      await db.execute<{ n: number }>(sql`select count(*)::int as n from drizzle.__drizzle_migrations`).catch(() => [{ n: 0 }])
    )[0]?.n ?? 0,
  );
