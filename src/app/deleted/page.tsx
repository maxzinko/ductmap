import { Suspense } from "react";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { Deleted } from "@/components/deleted/Deleted";
import { Ripples } from "@/components/ui/Ripples";
import { DELETED_COOKIE, DEMO_DELETED, deletedDemo, readDeleted } from "@/lib/deleted-board";
import { brandCss, DEFAULT_BRAND } from "@/lib/palette";
import { appUrl, mode } from "@/lib/server/instance";
import { boardsOf, currentUser } from "@/lib/server/session";

export const metadata: Metadata = { title: "Board deleted · Ductmap", robots: { index: false } };

/**
 * Where the cloud lands after Settings → Data → Delete (src/app/admin/settings/actions.ts → deleteBoard). The board's
 * name and what went with it come from a short-lived cookie the delete set (lib/deleted-board.ts); without one there's
 * nothing to confirm, so it's the admin. Whether you still have boards is read now, from your session.
 * Self-hosted instances never come here (the proxy answers /deleted with the 404 there).
 */
export default function DeletedPage({ searchParams }: PageProps<"/deleted">) {
  return (
    <>
      <style>{brandCss(DEFAULT_BRAND)}</style>
      <Suspense>
        <Gate searchParams={searchParams} />
      </Suspense>
      <Ripples />
    </>
  );
}

async function Gate({ searchParams }: Pick<PageProps<"/deleted">, "searchParams">) {
  await connection(); // the mode is the running server's, not the build's
  if (mode() !== "cloud") notFound();
  const site = new URL(appUrl()).host;
  // Development only: a sample board, to check the page without deleting one.
  const demo = deletedDemo(await searchParams, process.env.NODE_ENV);
  if (demo) return <Deleted view={{ board: DEMO_DELETED, others: demo === "others" ? 2 : 0, signedIn: true, site }} />;
  const board = readDeleted((await cookies()).get(DELETED_COOKIE)?.value);
  if (!board) redirect("/admin");
  const user = await currentUser();
  const others = user ? (await boardsOf(user.id)).length : 0;
  return <Deleted view={{ board, others, signedIn: !!user, site }} />;
}
