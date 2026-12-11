import { existsSync } from "node:fs";
import { Suspense } from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import type { WizardData } from "@/components/setup/types";
import { Wizard, WizardFallback } from "@/components/setup/Wizard";
import { LINK_MINUTES } from "@/lib/server/auth";
import { runChecks, VERSION } from "@/lib/server/checks";
import { appUrl, emailConfig, extras, instanceRow, mode, setupPending } from "@/lib/server/instance";
import { currentUser, roleOn } from "@/lib/server/session";
import { firstBoard, openedHost, setupSnapshot } from "@/lib/server/setup";
import { boardSettingsDefaults } from "@/db/schema";

export const metadata: Metadata = {
  title: "Set up Ductmap",
  robots: { index: false },
};

/** How long the owner who just finished still sees Done here (finishing re-renders this page). */
const DONE_FOR = 30 * 60_000;

/**
 * The first-run setup wizard. Self-hosted only, and only until setup is finished; after that it sends people to
 * the admin. Everything here depends on the request (the setup cookie, the session), so it streams in behind
 * Suspense.
 */
export default function SetupPage() {
  return (
    <Suspense fallback={<WizardFallback />}>
      <Gate />
    </Suspense>
  );
}

async function Gate() {
  if (mode() === "cloud") notFound();
  const data = await load();
  if (!data) redirect("/admin");
  return <Wizard data={data} />;
}

async function load(): Promise<WizardData | null> {
  // Request time only: what's here changes with the cookie, the session and the clock (cached instance settings).
  await connection();
  const h = await headers();
  const opened = await openedHost();
  const proto = (h.get("x-forwarded-proto") ?? "http").split(",")[0].trim();
  const base = {
    appUrl: appUrl(),
    openedOrigin: `${proto}://${opened}`,
    version: VERSION,
    docker: existsSync("/.dockerenv"),
    linkMinutes: LINK_MINUTES,
    callbacks: { github: `${appUrl()}/api/auth/callback/github`, google: `${appUrl()}/api/auth/callback/google` },
  };
  const empty = {
    owner: null,
    board: null,
    email: { source: null, skipped: false, smtp: null },
    extras: { github: null, google: null, gemini: null },
  };

  let pending: boolean;
  try {
    pending = await setupPending();
  } catch {
    // No database: nothing else can be read (not even the token), so show what the checks found.
    return { ...base, ...empty, unlocked: false, dbDown: true, finished: false, checks: await runChecks(opened), checkedAt: Date.now() };
  }

  if (!pending) return finished(base);

  const snap = await setupSnapshot();
  const checks = snap.unlocked ? await runChecks(opened) : null;
  const smtp = snap.email?.smtp;
  return {
    ...base,
    ...empty,
    unlocked: snap.unlocked,
    dbDown: false,
    finished: false,
    checks,
    checkedAt: checks ? Date.now() : null,
    owner: snap.owner,
    board: snap.board ?? null,
    email: snap.email
      ? {
          source: snap.email.source,
          skipped: snap.email.skipped,
          smtp: smtp
            ? { provider: smtp.provider, host: smtp.host, port: smtp.port, security: smtp.security, user: smtp.user, from: smtp.from, hasPassword: smtp.hasPassword }
            : null,
        }
      : empty.email,
    extras: snap.extras ?? empty.extras,
    callbacks: snap.callbacks ?? base.callbacks,
  };
}

/**
 * Setup is done. The owner who finished it a moment ago sees Done (finishing the setup re-renders this page, and a
 * reload shouldn't throw them out); everyone else goes to the admin.
 */
async function finished(base: Omit<WizardData, "unlocked" | "dbDown" | "finished" | "checks" | "checkedAt" | "owner" | "board" | "email" | "extras">) {
  const [row, user, board] = await Promise.all([instanceRow(), currentUser(), firstBoard()]);
  if (!user || !board || !row.setupCompletedAt || Date.now() - row.setupCompletedAt.getTime() > DONE_FOR) return null;
  if ((await roleOn(user.id, board.id)) !== "owner") return null;
  const [mail, ex] = await Promise.all([emailConfig(), extras()]);
  return {
    ...base,
    unlocked: true,
    dbDown: false,
    finished: true,
    checks: null,
    checkedAt: null,
    owner: { name: user.name, email: user.email },
    board: {
      name: board.name,
      tagline: board.tagline,
      websiteUrl: board.websiteUrl,
      brandColor: board.brandColor,
      logoUrl: board.logoUrl,
      sections: { ...boardSettingsDefaults.sections, ...board.settings.sections },
    },
    email: {
      source: mail.source,
      skipped: mail.skipped,
      smtp: mail.smtp && {
        provider: mail.smtp.provider,
        host: mail.smtp.host,
        port: mail.smtp.port,
        security: mail.smtp.security,
        user: mail.smtp.user,
        from: mail.smtp.from,
        hasPassword: !!mail.smtp.password,
      },
    },
    extras: {
      github: ex.github && { clientId: ex.github.clientId, source: ex.github.source },
      google: ex.google && { clientId: ex.google.clientId, source: ex.google.source },
      gemini: ex.gemini && { source: ex.gemini.source },
    },
  } satisfies WizardData;
}
