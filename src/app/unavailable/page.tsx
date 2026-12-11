import type { Metadata } from "next";
import { notFound } from "next/navigation";

export const metadata: Metadata = { title: "This page isn’t available", robots: { index: false, follow: false } };

// Nothing to navigate to instantly: it always throws to the not-found page, which validation can't render past.
export const instant = false;

/**
 * Where src/proxy.ts sends a suspended board's pages (boards.suspended_at). Thrown while prerendering, so the status
 * is 404 and search engines drop the pages.
 */
export default function Unavailable(): never {
  notFound();
}
