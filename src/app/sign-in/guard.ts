import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { boardForHost } from "@/lib/board";
import { getStatuses } from "@/lib/public-data";
import { safeNext } from "@/lib/safe-next";
import { setupPending } from "@/lib/server/instance";
import { currentUser } from "@/lib/server/session";

type Search = Record<string, string | string[] | undefined>;

export const param = (sp: Search, key: string) => {
  const v = sp[key];
  return Array.isArray(v) ? v[0] : v;
};

/**
 * Every sign-in page starts here: a fresh instance goes to the setup wizard, and someone already signed in goes
 * straight on to where they were headed. Returns that destination.
 */
export async function signInGuard(searchParams: Promise<Search>): Promise<string> {
  await connection(); // request data from here on (the setup check reads the clock for its cache)
  const next = safeNext(param(await searchParams, "next"));
  if (await setupPending()) redirect("/setup");
  if (await currentUser()) redirect(next);
  return next;
}

/** Whose Ductmap this is: the board at this address, its mark, and the address itself. */
export async function signInInstance() {
  const h = await headers();
  const host = (h.get("x-forwarded-host") ?? h.get("host") ?? "localhost").toLowerCase();
  const board = await boardForHost(encodeURIComponent(host));
  if (!board) return null;
  const tones = (await getStatuses(board.id)).map((s) => s.color);
  return { name: board.name, logoUrl: board.logoUrl, tones, address: board.customDomain ?? host };
}
