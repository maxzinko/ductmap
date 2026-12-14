import "server-only";
import type { Alert } from "./billing";
import { FOUNDING, FREE_TEAMMATES, PAID, periodPrice } from "@/lib/pricing";
import type { Mail } from "./mail";
import { SITE } from "@/lib/badge";

/**
 * Emails from Ductmap to the team: a branded card, short and personal (prototypes/37-emails.html). Inline styles
 * only, since email clients drop <style> blocks. Visitor emails (board-branded) are in src/lib/emails/visitor.ts.
 */

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// The Bars logo at h = 8 px: one quarter (2 px) is the grid, lengths 10 / 11 / 8 quarters (brand/index.html).
const MARK =
  '<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="padding:0 0 2px">' +
  '<div style="width:20px;height:8px;border-radius:4px;background:#5a3cf0"></div></td></tr>' +
  '<tr><td style="padding:0 0 2px 6px"><div style="width:22px;height:8px;border-radius:4px;background:#f2a33a"></div></td></tr>' +
  '<tr><td><div style="width:16px;height:8px;border-radius:4px;background:#2e9b5a"></div></td></tr></table>';

function layout(opts: { preheader: string; body: string; footer: string }) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body style="margin:0;padding:0;background:#f4f1fa;font-family:'Google Sans',Roboto,Arial,sans-serif;color:#1c1b22">
<div style="display:none;max-height:0;overflow:hidden">${esc(opts.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f1fa"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:24px">
<tr><td style="padding:28px 32px 0">${MARK}</td></tr>
<tr><td style="padding:20px 32px 28px;font-size:16px;line-height:1.5">${opts.body}</td></tr>
</table>
<p style="max-width:480px;margin:16px auto 0;font-size:12px;line-height:1.5;color:#6b6876">${opts.footer}</p>
</td></tr></table></body></html>`;
}

const button = (href: string, label: string) =>
  `<a href="${esc(href)}" style="display:inline-block;background:#5a3cf0;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 24px;border-radius:999px">${esc(label)}</a>`;

/** Sign-in email: a magic link, and a 6-digit code for when the link opens on another device. */
export function signInEmail(opts: { instance: string; url: string; code: string; minutes: number }): Omit<Mail, "to"> {
  const code = `${opts.code.slice(0, 3)} ${opts.code.slice(3)}`;
  return {
    subject: `Sign in to ${opts.instance}`,
    text: [
      `Sign in to ${opts.instance} with this link:`,
      opts.url,
      "",
      `Or type this code: ${code}`,
      "",
      `Both work once and run out in ${opts.minutes} minutes. If you didn't ask to sign in, ignore this email.`,
    ].join("\n"),
    html: layout({
      preheader: `Your code is ${code}`,
      body:
        `<h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;font-weight:600">Sign in to ${esc(opts.instance)}</h1>` +
        `<p style="margin:0 0 24px">Tap the button to sign in. It works once.</p>` +
        `<p style="margin:0 0 24px">${button(opts.url, "Sign in")}</p>` +
        `<p style="margin:0 0 8px;color:#6b6876">Signing in on another device? Type this code:</p>` +
        `<p style="margin:0;font-size:28px;letter-spacing:4px;font-weight:600">${code}</p>`,
      footer: `The link and code run out in ${opts.minutes} minutes. If you didn't ask to sign in, you can ignore this email.`,
    }),
  };
}

const ROLE_SAYS = {
  owner: "run everything, billing and deleting the board included",
  admin: "run everything except billing and deleting the board",
  editor: "triage requests, edit the roadmap and write the changelog",
} as const;

/** A teammate invite (Settings → Team): who asked, the role, one button. The link works for `days` days. */
export function inviteEmail(opts: {
  board: string;
  from: string;
  role: "owner" | "admin" | "editor";
  url: string;
  days: number;
}): Omit<Mail, "to"> {
  const role = opts.role === "admin" ? "an Admin" : opts.role === "owner" ? "the Owner" : "an Editor";
  const says = ROLE_SAYS[opts.role];
  return {
    subject: `${opts.from} invited you to ${opts.board}’s Ductmap`,
    text: [
      `${opts.from} invited you to help run ${opts.board}’s public roadmap, requests and changelog.`,
      `You'll join as ${role}: you can ${says}.`,
      "",
      `Join with this link:`,
      opts.url,
      "",
      `It works for ${opts.days} days. If you weren't expecting this, ignore this email.`,
    ].join("\n"),
    html: layout({
      preheader: `Join as ${role}. The link works for ${opts.days} days.`,
      body:
        `<h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;font-weight:600">${esc(opts.from)} invited you to ${esc(opts.board)}’s Ductmap</h1>` +
        `<p style="margin:0 0 16px">Help run ${esc(opts.board)}’s public roadmap, requests and changelog.</p>` +
        `<p style="margin:0 0 24px;padding:12px 16px;border-radius:16px;background:#ece6ff;color:#2a1a6e">You’ll join as <b>${role}</b>: you can ${esc(says)}.</p>` +
        `<p style="margin:0">${button(opts.url, "Join the team")}</p>`,
      footer: `The link works for ${opts.days} days and signs you in as this address. If you weren’t expecting this, you can ignore this email.`,
    }),
  };
}

/**
 * The start of a visitor's description on one line, cut at a word near `max` characters. Counted in code points, so
 * a cut never splits an emoji in half.
 */
export function excerpt(text: string, max = 200): string {
  const flat = Array.from(text.replace(/\s+/g, " ").trim());
  if (flat.length <= max) return flat.join("");
  const cut = flat.slice(0, max).join("");
  const space = cut.lastIndexOf(" ");
  return `${(space > cut.length * 0.6 ? cut.slice(0, space) : cut).replace(/[\s.,;:!?-]+$/, "")}…`;
}

/**
 * A new request reached the team (to everyone on it but the request's author): public and open for votes, or
 * waiting for approval. The title, excerpt and author's name are the visitor's words, escaped. One button opens it
 * in the Requests inbox (`url`); the footer says where an owner or admin turns these off (`settingsUrl`): editors get
 * them too, and can't change settings.
 */
export function newRequestEmail(opts: {
  board: string;
  title: string;
  description: string;
  author: string;
  type: "feature" | "bug";
  pending: boolean;
  url: string;
  settingsUrl: string;
}): Omit<Mail, "to"> {
  const title = opts.title.replace(/\s+/g, " ").trim();
  const chars = Array.from(title);
  const short = chars.length > 80 ? `${chars.slice(0, 79).join("")}…` : title;
  // A header is one line: a board name with a line break can't add one.
  const board = opts.board.replace(/[\r\n]+/g, " ");
  const what = opts.type === "bug" ? "bug report" : "request";
  const ex = excerpt(opts.description);
  const state = opts.pending
    ? "It’s waiting for your approval. Only your team sees it until someone approves it."
    : "It’s on your public page now, open for votes.";
  const off = (where: string) => `An owner or admin can turn these emails off in ${where}.`;
  return {
    subject: opts.pending ? `New ${what} to approve on ${board}: ${short}` : `New ${what} on ${board}: ${short}`,
    text: [
      `${opts.author} posted a new ${what} on ${opts.board}.`,
      "",
      title,
      ...(ex ? [ex] : []),
      "",
      state,
      "",
      `Open it in Requests:`,
      opts.url,
      "",
      `You’re getting this because you’re on ${opts.board}’s team. ${off("Settings → Requests")}`,
      opts.settingsUrl,
    ].join("\n"),
    html: layout({
      preheader: `${opts.author}: ${short}`,
      body:
        `<h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;font-weight:600">${opts.pending ? `A new ${what} to approve` : `A new ${what} on ${esc(opts.board)}`}</h1>` +
        `<p style="margin:0 0 16px">${esc(opts.author)} posted it on ${esc(opts.board)}.</p>` +
        `<p style="margin:0 0 ${ex ? 8 : 16}px;font-size:18px;line-height:1.4;font-weight:600;word-break:break-word">${esc(title)}</p>` +
        (ex ? `<p style="margin:0 0 16px;color:#6b6876;word-break:break-word">${esc(ex)}</p>` : "") +
        `<p style="margin:0 0 24px;padding:12px 16px;border-radius:16px;background:#ece6ff;color:#2a1a6e">${esc(state)}</p>` +
        `<p style="margin:0">${button(opts.url, opts.pending ? "Review it" : "Open in Requests")}</p>`,
      footer: `You’re getting this because you’re on ${esc(opts.board)}’s team. ${off(`<a href="${esc(opts.settingsUrl)}" style="color:#6b6876">Settings → Requests</a>`)}`,
    }),
  };
}

export function testEmail(opts: { instance: string }): Omit<Mail, "to"> {
  return {
    subject: `Email works for ${opts.instance}`,
    text: `This is a test from your Ductmap setup. Sign-in links and updates will arrive like this one.`,
    html: layout({
      preheader: "Sign-in links and updates will arrive like this one.",
      body:
        `<h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;font-weight:600">Email works</h1>` +
        `<p style="margin:0">This is a test from your Ductmap setup. Sign-in links and updates will arrive like this one.</p>`,
      footer: `Sent by ${esc(opts.instance)}'s Ductmap.`,
    }),
  };
}

/**
 * The trial ends soon (cloud, three days ahead, to the board's owners). Nothing is charged: without Pro the board
 * goes back to Free and keeps everything, so this is a heads-up, not a bill.
 */
export function trialEndingEmail(opts: { board: string; days: number; endsOn: Date; url: string }): Omit<Mail, "to"> {
  const when = opts.endsOn.toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
  const left = opts.days <= 1 ? "tomorrow" : `in ${opts.days} days`;
  return {
    subject: `${opts.board}’s Pro trial ends ${left}`,
    text: [
      `${opts.board}’s free trial of Ductmap Pro ends ${left}, on ${when}.`,
      "",
      "Nothing is charged. If you don't upgrade, the board moves to Free and keeps all its items, requests, votes and posts. Free shows a small “Made with Ductmap” badge, fits 5 teammates and uses the free link: a custom domain is disconnected.",
      "",
      `To keep Pro, upgrade in Settings → Plan & billing:`,
      opts.url,
    ].join("\n"),
    html: layout({
      preheader: `Nothing is charged. Without Pro, the board moves to Free and keeps its content.`,
      body:
        `<h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;font-weight:600">Your Pro trial ends ${esc(left)}</h1>` +
        `<p style="margin:0 0 16px">${esc(opts.board)}’s free trial of Ductmap Pro ends on ${esc(when)}.</p>` +
        `<p style="margin:0 0 24px;padding:12px 16px;border-radius:16px;background:#ece6ff;color:#2a1a6e">Nothing is charged. If you don’t upgrade, the board moves to Free and keeps all its items, requests, votes and posts. A custom domain is disconnected and the page goes back to its free link.</p>` +
        `<p style="margin:0">${button(opts.url, "Keep Pro")}</p>`,
      footer: `You’re getting this because you own ${esc(opts.board)} on Ductmap Cloud.`,
    }),
  };
}

/**
 * Billing turned on (cloud, to the owners of a board made before it): the board starts the same trial of Pro new
 * boards get. Sent once per board, with the trial (`backfillTrials`). The Terms promise this email.
 */
/** The Terms' section on plans, which changed when billing started (cloud only, like the trial email). */
const TERMS_URL = `${SITE}/terms`;

export function trialStartedEmail(opts: { board: string; days: number; endsOn: Date; founding: boolean; url: string }): Omit<Mail, "to"> {
  const when = opts.endsOn.toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
  const regular = `${periodPrice(PAID, "monthly")} or ${periodPrice(PAID, "yearly")}`;
  const price = opts.founding
    ? `Pro is ${periodPrice(FOUNDING, "monthly")} or ${periodPrice(FOUNDING, "yearly")} for the whole team, the founding price for teams who join now. It stays yours for as long as you stay (regular price ${regular}).`
    : `Pro is ${regular}, for the whole team.`;
  return {
    subject: `${opts.board} has ${opts.days} days of Ductmap Pro, free`,
    text: [
      `Ductmap Cloud now has two plans, Free and Pro. ${opts.board} is on Pro for the next ${opts.days} days, free, until ${when}. No card needed.`,
      "",
      price,
      "",
      `Nothing is charged unless you upgrade. If you don't, the board moves to Free and keeps all its items, requests, votes and posts. Free shows a small “Made with Ductmap” badge, fits ${FREE_TEAMMATES} teammates and uses the free link, not your own domain.`,
      "",
      "To see the plans or upgrade, open Settings → Plan & billing:",
      opts.url,
      "",
      `With the plans, our Terms and Privacy policy changed too, to cover payments: ${TERMS_URL}`,
    ].join("\n"),
    html: layout({
      preheader: `${opts.board} is on Pro until ${when}. No card needed, nothing is charged unless you upgrade.`,
      body:
        `<h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;font-weight:600">${opts.days} days of Pro, on us</h1>` +
        `<p style="margin:0 0 16px">Ductmap Cloud now has two plans, Free and Pro. ${esc(opts.board)} is on Pro for the next ${opts.days} days, until ${esc(when)}. No card needed.</p>` +
        `<p style="margin:0 0 16px">${esc(price)}</p>` +
        `<p style="margin:0 0 24px;padding:12px 16px;border-radius:16px;background:#ece6ff;color:#2a1a6e">Nothing is charged unless you upgrade. If you don’t, the board moves to Free and keeps all its items, requests, votes and posts.</p>` +
        `<p style="margin:0 0 24px">${button(opts.url, "See plans")}</p>` +
        `<p style="margin:0;font-size:14px">With the plans, our Terms and Privacy policy changed too, to cover payments. <a href="${TERMS_URL}">Read the Terms</a>.</p>`,
      footer: `You’re getting this because you own ${esc(opts.board)} on Ductmap Cloud.`,
    }),
  };
}

/**
 * A board's custom domain changed state (cloud, to the board's owners): it's live, it stopped working (the board is
 * back on its free link meanwhile), or it was removed because the board went back to Free.
 */
export type DomainNews = "live" | "broken" | "dropped" | "displaced" | "expired";

export function domainEmail(opts: { board: string; host: string; free: string; kind: DomainNews; reason?: string | null; url: string }): Omit<Mail, "to"> {
  const say = {
    live: {
      subject: `${opts.host} is live`,
      title: `${opts.host} is live`,
      lines: [`${opts.board}’s page now opens on ${opts.host}, with HTTPS. Links to ${opts.free} take visitors there.`],
      button: "See Settings",
    },
    broken: {
      subject: `${opts.host} stopped working`,
      title: `${opts.host} stopped working`,
      lines: [
        `We couldn’t reach ${opts.board}’s page on ${opts.host}${opts.reason ? `: ${opts.reason}` : "."}`,
        `Until it’s fixed, your page is on ${opts.free}, and links and emails use that address. We keep checking, and switch back once the domain works.`,
      ],
      button: "Check the DNS record",
    },
    dropped: {
      subject: `${opts.host} was disconnected`,
      title: `${opts.host} was disconnected`,
      lines: [
        `${opts.board} is on Free now, and custom domains come with Pro, so ${opts.host} no longer shows your page. It’s on ${opts.free} again.`,
        "Upgrade to Pro and add the domain again in Settings → Domain to bring it back.",
      ],
      button: "Open Settings",
    },
    displaced: {
      subject: `${opts.host} was connected to another board`,
      title: `${opts.host} went to another board`,
      lines: [
        `Another Ductmap board proved it controls ${opts.host} (its TXT record is in the domain’s DNS, and ${opts.board}’s isn’t), so the domain is connected there now and taken off ${opts.board}.`,
        "If the domain is yours, check who can change its DNS, then add it again in Settings → Domain.",
      ],
      button: "Open Settings",
    },
    expired: {
      subject: `${opts.host} wasn’t connected`,
      title: `${opts.host} wasn’t connected`,
      lines: [
        `We didn’t see ${opts.board}’s TXT record for ${opts.host} within a week, so we stopped waiting and took the domain off. Your page is on ${opts.free}.`,
        "To try again, add the domain in Settings → Domain and create both DNS records it shows.",
      ],
      button: "Open Settings",
    },
  }[opts.kind];
  return {
    subject: say.subject,
    text: [...say.lines, "", opts.url].join("\n"),
    html: layout({
      preheader: say.lines[0],
      body:
        `<h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;font-weight:600">${esc(say.title)}</h1>` +
        say.lines.map((l) => `<p style="margin:0 0 16px">${esc(l)}</p>`).join("") +
        `<p style="margin:8px 0 0">${button(opts.url, say.button)}</p>`,
      footer: `You’re getting this because you own ${esc(opts.board)} on Ductmap Cloud.`,
    }),
  };
}

const CONFIG_HINT = "Owners see “Custom domains are temporarily unavailable” until it’s fixed. Check VERCEL_API_TOKEN, VERCEL_TEAM_ID and VERCEL_PROJECT_ID.";

/**
 * To the operator (BILLING_ALERT_EMAIL): custom domains can't reach Vercel as set up (token, team, project), or
 * something else for a person to look at (`hint` says what to do).
 */
export function domainAlertEmail(detail: string, hint = CONFIG_HINT): Omit<Mail, "to"> {
  return {
    subject: "Custom domains need a look",
    text: [detail, "", hint].join("\n"),
    html: layout({
      preheader: detail,
      body:
        `<h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;font-weight:600">Custom domains need a look</h1>` +
        `<p style="margin:0 0 16px;font-family:monospace;font-size:14px">${esc(detail)}</p>` +
        `<p style="margin:0">${esc(hint)}</p>`,
      footer: "Sent by Ductmap Cloud to BILLING_ALERT_EMAIL, at most once a day.",
    }),
  };
}

/** To the operator (BILLING_ALERT_EMAIL): something billing won't settle by itself, for a person to look at in Stripe. */
export function billingAlertEmail(a: Alert, detail: string): Omit<Mail, "to"> {
  const money = a.amount != null && a.currency ? `${(a.amount / 100).toFixed(2)} ${a.currency.toUpperCase()}` : null;
  const facts = [`Reason: ${a.reason}`, `Board: ${a.boardId ?? "none"}`, `Subscription: ${a.subscriptionId ?? "none"}`, `Invoice: ${a.invoiceId ?? "none"}`, `Amount: ${money ?? "none"}`];
  return {
    subject: `Billing alert: ${a.reason}${money ? ` (${money})` : ""}`,
    text: [detail, "", ...facts, "", "Look it up in the Stripe Dashboard and settle it by hand."].join("\n"),
    html: layout({
      preheader: detail,
      body:
        `<h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;font-weight:600">Billing alert</h1>` +
        `<p style="margin:0 0 16px">${esc(detail)}</p>` +
        `<p style="margin:0 0 16px;font-family:monospace;font-size:14px">${facts.map(esc).join("<br>")}</p>` +
        `<p style="margin:0">Look it up in the Stripe Dashboard and settle it by hand.</p>`,
      footer: "Sent by Ductmap Cloud's billing to BILLING_ALERT_EMAIL.",
    }),
  };
}

/**
 * To the operator (BILLING_ALERT_EMAIL, or the contact address): an abuse report from /report. Everything in it but
 * the board's facts is the reporter's text, escaped. Replying goes to the reporter when they left an address.
 */
export function reportEmail(r: {
  url: string;
  reason: string;
  details: string;
  email: string | null;
  board: { name: string; slug: string; address: string; plan: string; owners: string[]; suspended: boolean } | null;
}): Omit<Mail, "to"> {
  const facts = r.board
    ? [
        `Board: ${r.board.name} (${r.board.slug}), ${r.board.address}`,
        `Plan: ${r.board.plan}${r.board.suspended ? ", already suspended" : ""}`,
        `Owner: ${r.board.owners.join(", ") || "none"}`,
      ]
    : ["Board: none matched that address"];
  const lines = [`Address: ${r.url}`, `Reason: ${r.reason}`, ...facts, `From: ${r.email ?? "no email given"}`];
  const act = r.board
    ? `To take it down: npm run suspend-board -- ${r.board.slug} (with production’s DATABASE_URL)`
    : "No board matched. If you find it, take it down with: npm run suspend-board -- <slug or domain>";
  return {
    subject: `Report: ${r.reason}, ${r.board ? r.board.address : r.url}`.slice(0, 200),
    replyTo: r.email ?? undefined,
    // The reporter's words quoted line by line, so none of them can pass for a line of ours (like the command below).
    text: [...lines, "", "Their details:", ...(r.details || "(no details)").split(/\r\n|[\r\n\u2028\u2029]/).map((l) => `> ${l}`), "", act].join("\n"),
    html: layout({
      preheader: `${r.reason}: ${r.url}`,
      body:
        `<h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;font-weight:600">A board was reported</h1>` +
        `<p style="margin:0 0 16px;font-family:monospace;font-size:14px;word-break:break-word">${lines.map(esc).join("<br>")}</p>` +
        `<p style="margin:0 0 4px;font-size:13px;color:#555">Their details:</p>` +
        `<blockquote style="margin:0 0 16px;padding:8px 12px;border-left:3px solid #ccc;white-space:pre-wrap;word-break:break-word">${esc(r.details || "(no details)")}</blockquote>` +
        `<p style="margin:0;font-family:monospace;font-size:13px;word-break:break-word">${esc(act)}</p>`,
      footer: "Sent by Ductmap Cloud to BILLING_ALERT_EMAIL for each report from /report.",
    }),
  };
}
