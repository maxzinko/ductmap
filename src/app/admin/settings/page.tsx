import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { SettingsScreen } from "@/components/admin/settings/Settings";
import { adminScope } from "@/lib/server/admin";
import { settingsData } from "@/lib/server/admin-settings";

export const metadata: Metadata = { title: "Settings" };

/**
 * The page's Server Actions get this too (src/app/admin/settings/actions.ts), and so does what they leave to `after()`:
 * deleting a board closes its subscriptions with Stripe once it has answered.
 */
export const maxDuration = 60;

/**
 * Settings (prototypes/34-admin-settings.html): the board, its roadmap statuses and areas, requests, changelog, the
 * address, the team, AI, email and data. Owners and admins change things; editors look around.
 */
export default function SettingsPage() {
  return (
    <Suspense>
      <Settings />
    </Suspense>
  );
}

async function Settings() {
  await connection();
  const scope = await adminScope();
  // Signed out or on no team: the admin layout shows sign-in or the no-team screen instead.
  if (!scope) return null;
  return <SettingsScreen data={await settingsData(scope)} />;
}
