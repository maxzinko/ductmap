/**
 * Date and target formatting for the public page, in English, from ISO day strings ("2026-11-04"). The server writes
 * them in UTC; a date that's a moment (when a request was posted) carries that moment too, and the browser writes it
 * again in the reader's own time zone once the page is up (useLocalDate), so "today" is their today.
 */

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** A Date as an ISO day in UTC: 2026-11-04. */
export const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** A Date as an ISO day where this code runs: in the browser, the reader's own time zone. */
export const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** "today" → "Today", for a value that stands on its own (a fact's value, not mid-sentence). */
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Invisible and control characters, except the joiners (ZWJ, ZWNJ) some scripts write names with. */
const INVISIBLE = /(?![\u200C\u200D])\p{C}/gu;
const HAS_INVISIBLE = new RegExp(INVISIBLE.source, "u");

/**
 * Why a name can't go on a public page: a link, an address, invisible or control characters, or no letter at all.
 * Null when it's fine, and for no name (clearing it is fine).
 */
export function nameProblem(name: string): string | null {
  if (!name.trim()) return null;
  const bad = HAS_INVISIBLE.test(name) || /[/:@<>\\]|www\.|[\p{L}\p{N}]\.\p{L}{2,}/iu.test(name.replace(/[\u200C\u200D]/g, "")) || !/\p{L}/u.test(name);
  return bad ? "Just your name, please: no links or addresses." : null;
}

/**
 * How a visitor's name shows on the public page: the first name and the last name's initial ("Maksym Zinko" →
 * "Maksym Z."), so a full name is never public. Null when there's no name to show. The first name is cut at 24
 * characters, so a name can't carry a sentence or a link onto the page.
 */
export function publicName(name: string | null | undefined): string | null {
  // Whitespace (a tab or a newline too) separates words before anything invisible is dropped.
  let clean = (name ?? "").replace(/\s+/g, " ").replace(INVISIBLE, "").trim();
  // "Zinko, Maksym": a one-word family name first. Otherwise what follows a comma is a suffix ("Maksym Zinko, PhD").
  const comma = clean.match(/^([^,\s]+),\s*([^,]+)/);
  if (comma) clean = `${comma[2]} ${comma[1]}`;
  else clean = clean.split(",")[0];
  const words = clean.split(/\s+/).filter(Boolean);
  if (!words.length || !/\p{L}/u.test(clean)) return null;
  const first = [...words[0]].slice(0, 24).join("");
  const initial = words.length > 1 ? (/\p{L}/u.exec(words[words.length - 1])?.[0] ?? "") : "";
  const [head = "", ...rest] = first;
  const shown = head.toUpperCase() + rest.join("");
  return initial ? `${shown} ${initial.toUpperCase()}.` : shown;
}

function parts(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return { y, m: m - 1, d };
}

/** "4 Nov", or "4 Nov 2026" with the year. */
export function shortDate(iso: string, withYear = false) {
  const { y, m, d } = parts(iso);
  return `${d} ${MON[m]}${withYear ? ` ${y}` : ""}`;
}

/** "4 November 2026". */
export function longDate(iso: string) {
  const { y, m, d } = parts(iso);
  return `${d} ${MONL[m]} ${y}`;
}

/** "today", "yesterday", "3 days ago", "2 weeks ago", "4 months ago". */
export function relative(iso: string, today: string) {
  const days = Math.round((Date.parse(today) - Date.parse(iso)) / 864e5);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  if (days < 14) return "1 week ago";
  if (days < 31) return `${Math.floor(days / 7)} weeks ago`;
  const months = Math.round(days / 30.4);
  return months <= 1 ? "1 month ago" : `${months} months ago`;
}

export type Target = { short: string; mid: string; long: string };

/**
 * An item's loose target: month "2026-11" → Nov / Nov 2026 / November 2026, quarter "2027-Q1" → Q1 / Q1 2027 / Q1 2027.
 * `mid` is for tight spots that still need the year, like the item detail's date chip.
 */
export function target(kind: "none" | "soon" | "month" | "quarter", value: string | null): Target | null {
  if (kind === "soon") return { short: "Soon", mid: "Soon", long: "Soon" };
  if (!value) return null;
  if (kind === "month") {
    const [y, m] = value.split("-").map(Number);
    if (!y || !m || m < 1 || m > 12) return null;
    return { short: MON[m - 1], mid: `${MON[m - 1]} ${y}`, long: `${MONL[m - 1]} ${y}` };
  }
  if (kind === "quarter") {
    const match = /^(\d{4})-(Q[1-4])$/.exec(value);
    return match ? { short: match[2], mid: `${match[2]} ${match[1]}`, long: `${match[2]} ${match[1]}` } : null;
  }
  return null;
}
