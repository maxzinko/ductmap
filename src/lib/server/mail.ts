import "server-only";
import nodemailer from "nodemailer";
import { emailConfig, type Smtp } from "./instance";

export type Mail = {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Extra headers, e.g. List-Unsubscribe on visitor emails. */
  headers?: Record<string, string>;
  /** Shown as the sender's name ("Harbor"), with the configured From address. */
  fromName?: string;
  replyTo?: string;
  /** A fixed Message-ID ("<id@domain>"), so a resend of the same email reads as the same message. */
  messageId?: string;
};

/** "Ductmap <noreply@x>" with a new name, keeping the address. */
function withName(from: string, name?: string) {
  if (!name) return from;
  const address = /<([^>]+)>/.exec(from)?.[1] ?? from.trim();
  return `"${name.replace(/["\\\r\n]/g, "")}" <${address}>`;
}

function transport(smtp: Smtp) {
  return nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.security === "tls",
    requireTLS: smtp.security === "starttls",
    ignoreTLS: smtp.security === "none",
    auth: smtp.user ? { user: smtp.user, pass: smtp.password } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
}

/**
 * Sends an email through the configured SMTP server. With no server yet (a fresh self-hosted instance), it prints
 * the email to the server log instead, so sign-in links still reach the owner: `docker compose logs app`.
 */
export async function sendMail(mail: Mail): Promise<{ delivered: "smtp" | "log" }> {
  const { smtp } = await emailConfig();
  if (smtp) {
    try {
      await deliver(smtp, mail);
      return { delivered: "smtp" };
    } catch (error) {
      console.error(`[ductmap] Couldn't send "${mail.subject}" to ${mail.to}:`, describeSmtpError(error).reply);
    }
  }
  console.log(
    [
      "",
      `[ductmap] ── Email to ${mail.to} (${smtp ? "SMTP failed, so" : "no SMTP server set up yet, so"} it's printed here) ──`,
      `Subject: ${mail.subject}`,
      "",
      mail.text,
      "[ductmap] ──",
      "",
    ].join("\n"),
  );
  return { delivered: "log" };
}

/** Sends through SMTP and throws on failure (the outbox retries). */
export async function deliver(smtp: Smtp, mail: Mail) {
  const { fromName, headers, ...rest } = mail;
  await transport(smtp).sendMail({ from: withName(smtp.from, fromName), headers, ...rest });
}

export type SmtpFailure = "refused" | "not-found" | "timeout" | "auth" | "tls" | "sender" | "other";

/** Turns nodemailer's errors into the kinds the setup screen explains (see prototypes/39, Email step). */
export function describeSmtpError(error: unknown): { kind: SmtpFailure; reply: string } {
  // A name with several addresses (localhost is ::1 and 127.0.0.1) fails as an AggregateError with an empty
  // message; the reasons are inside it.
  const inner = (error as { errors?: unknown[] } | null)?.errors;
  if (Array.isArray(inner) && inner.length && !(error as Error).message) {
    const reply = inner.map((x) => (x instanceof Error ? x.message : String(x))).join("; ");
    return { kind: describeSmtpError(inner[inner.length - 1]).kind, reply };
  }
  const e = error as { code?: string; responseCode?: number; response?: string; message?: string };
  const reply = (e.response ?? e.message ?? String(error)).trim();
  if (e.code === "EAUTH" || e.responseCode === 535 || e.responseCode === 534) return { kind: "auth", reply };
  if (e.code === "ECONNREFUSED" || /ECONNREFUSED/.test(reply)) return { kind: "refused", reply };
  if (e.code === "EDNS" || /ENOTFOUND|EAI_AGAIN/.test(reply)) return { kind: "not-found", reply };
  if (e.code === "ETIMEDOUT" || /timed? ?out/i.test(reply)) return { kind: "timeout", reply };
  if (e.code === "ETLS" || /certificate|SSL|TLS|wrong version number/i.test(reply)) return { kind: "tls", reply };
  if (e.code === "EENVELOPE" || (e.responseCode && e.responseCode >= 550 && e.responseCode < 560)) return { kind: "sender", reply };
  return { kind: "other", reply };
}

/** Sends a real test email with the given settings, before they're saved. */
export async function testSmtp(smtp: Smtp, to: string, mail: Omit<Mail, "to">) {
  try {
    await transport(smtp).sendMail({ from: smtp.from, to, ...mail });
    return { ok: true as const };
  } catch (error) {
    return { ok: false as const, ...describeSmtpError(error) };
  }
}
