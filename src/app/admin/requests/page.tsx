import { Suspense } from "react";
import type { Metadata } from "next";
import { Triage, TriageLoading } from "@/components/admin/requests/Triage";
import { triageData } from "@/lib/server/admin-requests";
import { adminFrame } from "../context";

export const metadata: Metadata = { title: "Requests" };

/**
 * Requests triage (prototypes/30-admin-triage.html): the inbox of new requests on the left, the selected one and
 * every decision on the right. The inbox is read at request time, so it streams in behind a skeleton; signed out or
 * on no team, it renders nothing (the layout shows sign-in or the no-team screen).
 */
export default function RequestsPage({ searchParams }: PageProps<"/admin/requests">) {
  return (
    <Suspense fallback={<TriageLoading />}>
      <Inbox searchParams={searchParams} />
    </Suspense>
  );
}

async function Inbox({ searchParams }: Pick<PageProps<"/admin/requests">, "searchParams">) {
  const { scope } = await adminFrame();
  if (!scope) return null;
  const open = (await searchParams).request;
  return <Triage data={await triageData(scope)} open={typeof open === "string" ? open : undefined} />;
}
