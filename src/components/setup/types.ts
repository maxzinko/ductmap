import type { Check } from "@/lib/server/checks";
import type { Section } from "@/lib/view";

/** What the setup page hands the wizard: setupSnapshot() plus a few facts about the server. No secrets. */
export type WizardData = {
  appUrl: string;
  /** Where this page was opened, e.g. "http://192.168.1.20:3000". */
  openedOrigin: string;
  version: string;
  /** Running in a container (so "localhost" means the container itself). */
  docker: boolean;
  linkMinutes: number;
  unlocked: boolean;
  /** Postgres can't be reached, so nothing else could be read. */
  dbDown: boolean;
  checks: Check[] | null;
  checkedAt: number | null;
  /** Setup was finished a moment ago by this owner: show Done. */
  finished: boolean;
  owner: { name: string; email: string } | null;
  board: {
    name: string;
    tagline: string | null;
    websiteUrl: string | null;
    brandColor: string;
    logoUrl: string | null;
    sections: Record<Section, boolean>;
  } | null;
  email: {
    source: "env" | "db" | null;
    skipped: boolean;
    smtp: {
      provider: Provider;
      host: string;
      port: number;
      security: Security;
      user: string;
      from: string;
      hasPassword: boolean;
    } | null;
  };
  extras: {
    github: { clientId: string; source: "env" | "db" } | null;
    google: { clientId: string; source: "env" | "db" } | null;
    gemini: { source: "env" | "db" } | null;
  };
  callbacks: { github: string; google: string };
};

export type Provider = "resend" | "postmark" | "mailgun" | "ses" | "other";
export type Security = "starttls" | "tls" | "none";
export type Step = "server" | "owner" | "product" | "email" | "extras" | "done";
export const STEPS: Step[] = ["server", "owner", "product", "email", "extras", "done"];
export const STEP_LABEL: Record<Step, string> = {
  server: "Server",
  owner: "Owner",
  product: "Product",
  email: "Email",
  extras: "Extras",
  done: "Done",
};

/** Where to pick up after a reload. */
export function resumeStep(d: WizardData): Step {
  if (d.finished) return "done";
  if (!d.unlocked || !d.owner) return "server";
  if (!d.board) return "product";
  if (!d.email.source && !d.email.skipped) return "email";
  return "extras";
}
