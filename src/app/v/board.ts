import { headers } from "next/headers";
import { boardForHost } from "@/lib/board";

/** The board a visitor's email page belongs to: the one this host serves, like the public pages (lib/board.ts). */
export async function hostBoard() {
  const h = await headers();
  return boardForHost((h.get("x-forwarded-host") ?? h.get("host") ?? "localhost").split(",")[0].trim().toLowerCase());
}
