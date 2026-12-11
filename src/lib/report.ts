/**
 * Abuse reports (cloud only): the reasons the /report form offers, and the link a board's footer puts next to the
 * badge. The server side is src/lib/server/reports.ts.
 */

export const REPORT_REASONS = [
  { value: "spam", label: "Spam", sub: "Ads, junk, or email nobody asked for." },
  { value: "phishing", label: "Phishing or a scam", sub: "It asks for passwords, payment or personal details under false pretences." },
  { value: "illegal", label: "Illegal content", sub: "Malware, or content that breaks the law or someone’s rights." },
  { value: "impersonation", label: "Pretends to be someone else", sub: "It passes for another person, product or company." },
  { value: "other", label: "Something else", sub: "Tell us in the details." },
] as const;

export type ReportReason = (typeof REPORT_REASONS)[number]["value"];

export const reportReasons = REPORT_REASONS.map((r) => r.value) as [ReportReason, ...ReportReason[]];

/** The footer's "Report" link: the report form on the app's host, with this board's address filled in. */
export const reportHref = (appUrl: string, boardAddress: string) => `${appUrl}/report?board=${encodeURIComponent(boardAddress)}`;

/** The host in what someone pasted ("harbor.ductmap.app/requests", or a full URL), or null if there isn't one. */
export function reportedHost(raw: string): string | null {
  const text = raw.trim();
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`;
  if (!URL.canParse(withScheme)) return null;
  const url = new URL(withScheme);
  if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password) return null;
  const host = url.hostname.toLowerCase();
  return host.includes(".") ? host : null;
}
