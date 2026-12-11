import type { Metadata } from "next";
import { notFound } from "next/navigation";

export const metadata: Metadata = { title: "Page not found" };

// Nothing to navigate to instantly: it always throws to the not-found page, which validation can't render past.
export const instant = false;

/** Any path on a board's address that isn't one of its pages. Thrown while prerendering, so the status is 404. */
export default function Missing(): never {
  notFound();
}
