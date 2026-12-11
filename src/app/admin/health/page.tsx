import { Suspense } from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { HealthScreen } from "@/components/setup/HealthScreen";
import { LINK_MINUTES } from "@/lib/server/auth";
import { runChecks, VERSION } from "@/lib/server/checks";
import { appUrl, emailConfig, extras, mode, setupPending } from "@/lib/server/instance";
import { requireUser } from "@/lib/server/session";
import { openedHost, runsInstance } from "@/lib/server/setup";
import { recheck } from "./actions";

export const metadata: Metadata = { title: "Instance health" };

/**
 * Instance health (prototypes/39-selfhost-setup.html): the setup's server checks plus email, sign-in, extras and
 * upkeep, for the instance's owner. Anyone else gets a 404.
 */
export default function HealthPage() {
  return (
    <Suspense>
      <Health />
    </Suspense>
  );
}

async function Health() {
  await connection();
  // The instance's own health is for whoever runs it; in the cloud that's not a board's owner.
  if (mode() === "cloud") notFound();
  const user = await requireUser("/admin/health");
  if (!(await runsInstance(user.id))) notFound();

  const h = await headers();
  const opened = await openedHost();
  const proto = (h.get("x-forwarded-proto") ?? "http").split(",")[0].trim();
  const [{ checks, at }, mail, ex, pending] = await Promise.all([checked(opened), emailConfig(), extras(), setupPending()]);

  return (
    <HealthScreen
      info={{
        appUrl: appUrl(),
        openedOrigin: `${proto}://${opened}`,
        version: VERSION,
        email: mail.smtp && mail.source ? { host: mail.smtp.host, port: mail.smtp.port, source: mail.source } : null,
        github: !!ex.github,
        google: !!ex.google,
        ai: !!ex.gemini,
        linkMinutes: LINK_MINUTES,
        setupOpen: pending,
      }}
      checks={checks}
      checkedAt={at}
      recheck={recheck}
    />
  );
}

async function checked(host: string) {
  return { checks: await runChecks(host), at: Date.now() };
}
