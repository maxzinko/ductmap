import "server-only";
import { headers } from "next/headers";
import { boardForHost } from "@/lib/board";
import { settingsOf } from "@/lib/board-view";
import { ownerVerified } from "@/lib/public-data";
import { appUrl, mode } from "./instance";
import { boardOrigin } from "./notify";

/**
 * What search engines see per host (robots.txt and sitemap.xml). In the cloud, the app's host is the marketing site
 * (home, pricing, privacy, terms); every other host is a board. Self-hosted, every host is the board.
 */
export async function crawlTarget() {
  const host = await requestHost();
  const app = new URL(appUrl());
  if (mode() === "cloud" && host === app.host.toLowerCase()) {
    return { kind: "site" as const, origin: app.origin, paths: ["/", "/pricing", "/privacy", "/terms", "/dpa"] };
  }
  const board = host ? await boardForHost(host) : null;
  if (!board || board.suspendedAt) return null;
  // Cloud boards stay out of search until the owner's email is verified (the page is noindex until then too).
  if (mode() === "cloud" && !(await ownerVerified(board.id))) return null;
  // A board's own address, whichever host asked: its live custom domain or its free link in the cloud (https), APP_URL
  // when self-hosted. So a sitemap fetched on the free link lists the custom domain once that's live.
  const origin = mode() === "cloud" ? boardOrigin(board) : app.origin;
  const s = settingsOf(board).sections;
  const paths = [s.roadmap && "/", s.requests && "/requests", s.changelog && "/changelog"].filter((p): p is string => !!p);
  return { kind: "board" as const, origin, paths };
}

/** Pages that are for the team, or one person, never for search results. */
export const PRIVATE_PATHS = ["/admin", "/sign-in", "/invite", "/setup", "/start", "/api/", "/v/"];

/**
 * Whether this host is a suspended board. Its robots.txt then lets crawlers in, so they see its pages are gone (the
 * 404 from /unavailable) and drop them; "Disallow: /" would keep the old ones listed.
 */
export async function suspendedHere() {
  const host = await requestHost();
  return !!host && !!(await boardForHost(host))?.suspendedAt;
}

async function requestHost() {
  const h = await headers();
  return (h.get("x-forwarded-host") ?? h.get("host") ?? "").split(",")[0].trim().toLowerCase();
}
