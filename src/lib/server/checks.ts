import "server-only";
import { access, constants, mkdir, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import pkg from "../../../package.json";
import { appUrl, authSecret, countMigrations, emailConfig } from "./instance";
import { blobConnected, uploadsDir } from "./uploads";

/**
 * The server checks on the setup's first step and in Instance health (prototypes/39-selfhost-setup.html).
 * Each check says what it found in plain words; the page adds the fix steps for a failed one by `id`.
 */

export type CheckState = "ok" | "warn" | "err";
export type Check = {
  id: "url" | "db" | "secret" | "email" | "storage" | "version";
  state: CheckState;
  /** What the check found, e.g. "APP_URL=http://localhost:3000". */
  value: string;
  /** One sentence for the person setting up. */
  message: string;
  /** Extra detail for a failure: the error the server got. */
  detail?: string;
};

export const VERSION = pkg.version;

const hostOf = (url: string) => {
  try {
    return new URL(url).host.toLowerCase();
  } catch {
    return url.toLowerCase();
  }
};

/** `openedHost` is the Host the browser used, so the URL check can compare it with APP_URL. */
export async function runChecks(openedHost: string): Promise<Check[]> {
  const url = appUrl();
  const opened = openedHost.toLowerCase();
  const checks: Check[] = [];

  checks.push(
    hostOf(url) === opened
      ? { id: "url", state: "ok", value: `APP_URL=${url}`, message: "Matches the address you opened." }
      : {
          id: "url",
          state: "err",
          value: `APP_URL=${url}`,
          message: `You opened ${opened}, but APP_URL says ${hostOf(url)}.`,
        },
  );

  try {
    const [{ server_version: version }] = await db.execute<{ server_version: string }>(sql`show server_version`);
    const applied = await countMigrations();
    checks.push({
      id: "db",
      state: "ok",
      value: "Postgres",
      message: `Postgres ${version.split(" ")[0]}, connected. ${applied} migration${applied === 1 ? "" : "s"} applied.`,
    });
  } catch (error) {
    checks.push({
      id: "db",
      state: "err",
      value: "Postgres",
      message: "Can’t reach Postgres.",
      detail: error instanceof Error ? error.message : String(error),
    });
    // Everything below reads the database, so stop here.
    return checks;
  }

  const secret = await authSecret();
  checks.push(
    secret.source === "env"
      ? { id: "secret", state: "ok", value: "AUTH_SECRET", message: "Set. It keeps sign-in sessions safe." }
      : {
          id: "secret",
          state: "ok",
          value: "Generated",
          message: "Made on first start and kept in the database. Set AUTH_SECRET to manage it yourself.",
        },
  );

  const email = await emailConfig();
  checks.push(
    email.smtp
      ? {
          id: "email",
          state: "ok",
          value: `${email.smtp.host}:${email.smtp.port}`,
          message: email.source === "env" ? `Sending through ${email.smtp.host} (SMTP_URL).` : `Sending through ${email.smtp.host}.`,
        }
      : {
          id: "email",
          state: "warn",
          value: "SMTP not set",
          message: "Not set up yet, and that’s fine. Until it is, sign-in links print to the server log.",
        },
  );

  const dir = uploadsDir();
  if (blobConnected()) {
    checks.push({ id: "storage", state: "ok", value: "Vercel Blob", message: "Logos and images are saved in the connected Blob store." });
  } else try {
    await mkdir(dir, { recursive: true });
    await access(dir, constants.W_OK);
    const probe = join(dir, `.write-test-${process.pid}`);
    await writeFile(probe, "ok");
    await unlink(probe);
    checks.push({ id: "storage", state: "ok", value: dir, message: "Logos and images are saved here. Back it up with the database." });
  } catch (error) {
    checks.push({
      id: "storage",
      state: "warn",
      value: dir,
      message: "Can’t write uploads here, so logos can’t be uploaded.",
      detail: error instanceof Error ? error.message : String(error),
    });
  }

  checks.push({ id: "version", state: "ok", value: `v${VERSION}`, message: `Ductmap v${VERSION}.` });
  return checks;
}
