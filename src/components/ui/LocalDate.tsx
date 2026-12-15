"use client";

import { useSyncExternalStore } from "react";
import { localDay, longDate, relative, shortDate } from "@/lib/format";
import type { DateView } from "@/lib/view";

const never = () => () => {};

/**
 * A date in the reader's own time zone. The server writes dates in UTC (pages are cached for everyone), so someone in
 * Toronto would see an idea posted at 7:30 pm yesterday as "today". A date that's a moment (`at`) is written again in
 * the browser once the page has hydrated; the first paint, and a plain day like a ship date, stay as the server wrote
 * them.
 */
export function useLocalDate(date: DateView): DateView {
  const browser = useSyncExternalStore(never, () => true, () => false);
  if (!browser || !date.at) return date;
  const day = localDay(new Date(date.at));
  return { iso: day, short: shortDate(day), long: longDate(day), ago: relative(day, localDay(new Date())), at: date.at };
}

/** A date's text in the reader's time zone, for places that aren't client components themselves. */
export function LocalDate({ date, show }: { date: DateView; show: "ago" | "short" | "long" }) {
  return useLocalDate(date)[show];
}
