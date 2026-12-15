/**
 * Date and target formatting for the public page. Everything is computed on the server from ISO day strings
 * ("2026-11-04"), in English and in UTC, so the server and the browser always render the same text.
 */

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** A Date as an ISO day in UTC: 2026-11-04. */
export const isoDay = (d: Date) => d.toISOString().slice(0, 10);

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
