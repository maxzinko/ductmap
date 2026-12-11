"use server";

import { headers } from "next/headers";
import { mode } from "@/lib/server/instance";
import { LIMITS } from "@/lib/server/limits";
import { reportedHost } from "@/lib/report";
import { allow, clientIp } from "@/lib/server/rate-limit";
import { fileReport, reportInput, ReportError } from "@/lib/server/reports";

export type ReportFields = { url: string; reason: string; details: string; email: string };
export type ReportState = { sent: true } | { sent: false; error: string; field?: string; values: ReportFields } | null;

/** The /report form. Cloud only; a few per IP an hour (limits.ts), and a ceiling for everyone in reports.ts. */
export async function sendReport(_prev: ReportState, form: FormData): Promise<ReportState> {
  const values: ReportFields = {
    url: String(form.get("url") ?? ""),
    reason: String(form.get("reason") ?? ""),
    details: String(form.get("details") ?? ""),
    email: String(form.get("email") ?? ""),
  };
  if (mode() !== "cloud") return { sent: false, error: "Reports are for Ductmap Cloud. Contact whoever runs this server.", values };
  // A field people never see: a bot that fills in everything gets a thank-you and nothing is sent.
  if (String(form.get("website") ?? "")) return { sent: true };
  // Only a report that checks out counts, so a typo doesn't use up one of the few an hour. Counted before anything
  // waits on the database, so a burst from one address can't all slip past the limit together. A report that doesn't
  // check out goes on to fileReport, which says what's wrong.
  const parsed = reportInput.safeParse(values);
  if (parsed.success && reportedHost(parsed.data.url) && !allow(`report:${clientIp(await headers())}`, LIMITS.reportsPerIp)) {
    return { sent: false, error: "That’s a lot of reports from here. Try again in an hour, or email us.", values };
  }
  try {
    await fileReport(values);
    return { sent: true };
  } catch (error) {
    if (error instanceof ReportError) return { sent: false, error: error.message, field: error.field, values };
    console.error("[ductmap] Report failed:", error);
    return { sent: false, error: "Something went wrong on our side. Try again, or email us.", values };
  }
}
