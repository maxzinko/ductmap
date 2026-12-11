/**
 * The emails visitors get (prototypes/37-emails.html, "To visitors"): close-the-loop updates on what they voted for
 * or posted, the email confirmation, and the changelog. Each returns the subject, HTML, a hand-written text/plain
 * part and the headers, for one recipient (their name and their own unsubscribe link are in it).
 *
 * Copy follows 37. Where 37 shows something Ductmap doesn't have yet (comments on requests, per-idea unsubscribe,
 * blocking an address), the email leaves it out rather than link to nothing.
 */
import type { Swatch } from "@/lib/palette";
import { inlineText, parseInline, parsePostBody, type Inline, type NoteTag } from "@/lib/post-body";
import {
  avatar,
  box,
  button,
  card,
  checks,
  chip,
  esc,
  hi,
  link,
  p,
  Paint,
  plain,
  rule,
  signature,
  track,
  type BuiltMail,
  type MailBoard,
  type MailTo,
} from "./layout";

export type { BuiltMail, MailBoard, MailTo } from "./layout";

const MONL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "4 November" (UTC, like the public page). */
export const dayMonth = (d: Date) => `${d.getUTCDate()} ${MONL[d.getUTCMonth()]}`;
const dayMon = (d: Date) => `${d.getUTCDate()} ${MON[d.getUTCMonth()]}`;
const longDay = (d: Date) => `${dayMonth(d)} ${d.getUTCFullYear()}`;
/** "9–15 November", "28 October – 3 November", across years with the year. */
export function dayRange(from: Date, to: Date) {
  if (from.getUTCFullYear() !== to.getUTCFullYear()) return `${longDay(from)} – ${longDay(to)}`;
  if (from.getUTCMonth() !== to.getUTCMonth()) return `${dayMonth(from)} – ${dayMonth(to)}`;
  return `${from.getUTCDate()}–${dayMonth(to)}`;
}
const ordinal = (n: number) => {
  const s = n % 100 >= 11 && n % 100 <= 13 ? "th" : (({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th");
  return `${n}${s}`;
};
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;

/** Why someone gets an update: they voted, or it's their own request. */
export type Reason = "voted" | "posted";
const why = (b: MailBoard, reason: Reason, title: string) =>
  `You’re getting this because you ${reason === "posted" ? "suggested" : "voted for"} “${title}” on ${b.host}.`;
const UPDATES = { unsubscribe: "Unsubscribe", preferences: true } as const;

/** A short plain excerpt of Markdown, cut at a word. */
export function excerpt(md: string, max = 220) {
  const text = md
    .replace(/\r?\n+/g, " ")
    .replace(/^#+\s*/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`>#]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > max ? `${text.slice(0, max - 2).replace(/\s+\S*$/, "")}…` : text;
}

/* ---------- inline Markdown for posts ---------- */

const absolute = (b: MailBoard, href: string) =>
  href.startsWith("/") || href.startsWith("#") ? `${b.origin}${href.startsWith("#") ? "/changelog" : ""}${href}` : href;

function inlineHtml(c: Paint, nodes: Inline[]): string {
  return nodes
    .map((n) => {
      if (n.t === "text") return esc(n.v);
      if (n.t === "a") return link(c, inlineHtml(c, n.c), absolute(c.board, n.href));
      return `<${n.t}>${inlineHtml(c, n.c)}</${n.t}>`;
    })
    .join("");
}

function inlinePlain(b: MailBoard, nodes: Inline[]): string {
  return nodes
    .map((n) => {
      if (n.t === "text") return n.v;
      if (n.t === "a") return `${inlinePlain(b, n.c)} (${absolute(b, n.href)})`;
      return inlinePlain(b, n.c);
    })
    .join("");
}

const TAG: Record<NoteTag, { label: string; tone: Swatch }> = {
  new: { label: "New", tone: "green" },
  improved: { label: "Improved", tone: "blue" },
  fixed: { label: "Fixed", tone: "orange" },
};

/* ---------- Your idea shipped ---------- */

export type ShippedInput = {
  to: MailTo;
  reason: Reason;
  item: { title: string; description: string; url: string };
  /** When they voted (or posted), for "In September you voted for…". */
  since: Date | null;
  /** "You were the 4th of 66 people to ask for this." */
  rank: { n: number; of: number } | null;
  /** The changelog post that announced it, when it went out with one. */
  post: { url: string; notes: string[] } | null;
  /** Other ideas of theirs that shipped in the same go. */
  alsoShipped: string[];
  /** The teammate who shipped it, for the signature. */
  by: string | null;
};

export function shippedEmail(b: MailBoard, x: ShippedInput): BuiltMail {
  const c = new Paint(b, doneColor(b));
  const done = b.statuses.find((s) => s.kind === "done");
  const month = x.since ? MONL[x.since.getUTCMonth()] : null;
  const asked = x.reason === "posted" ? "suggested" : "voted for";
  const open = month ? `In ${month} you ${asked}` : `You ${asked}`;
  const what = x.post?.notes.length ? x.post.notes.slice(0, 4) : x.item.description.trim() ? [excerpt(x.item.description)] : [];
  const also = x.alsoShipped.length ? `It also brings ${list(x.alsoShipped.map((t) => `“${t}”`))}, which you asked for too.` : null;
  const rank =
    x.rank && x.rank.of > 1
      ? `You were the ${ordinal(x.rank.n)} of ${x.rank.of.toLocaleString("en")} people to ask for this. Votes like yours decide what ${b.name} builds next.`
      : null;
  const cta = x.post ? x.post.url : x.item.url;
  const site: [string, string] | undefined = b.websiteUrl ? [`Open ${b.name}`, b.websiteUrl] : undefined;

  const body =
    p(c, esc(hi(x.to.name))) +
    p(c, `${esc(open)} <b>${esc(x.item.title)}</b>. As of today, it’s live in ${esc(b.name)}.`) +
    (what.length ? (what.length > 1 ? checks(c, what.map(esc)) : p(c, esc(what[0]))) : "") +
    (also ? p(c, esc(also)) : "") +
    (rank
      ? box(
          c,
          `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td${c.st({ fg: c.r("strong") }, "width:76px;vertical-align:middle;font-size:34px;line-height:38px;font-weight:800;letter-spacing:-0.02em")}>#${x.rank!.n}</td><td style="vertical-align:middle">${esc(rank)}</td></tr></table>`,
        )
      : "") +
    button(c, "See what’s new", cta, { alt: site }) +
    signature(c, "Thanks for telling us what you needed.", x.by ?? `The ${b.name} team`);

  const text = [
    hi(x.to.name),
    "",
    `${open} "${x.item.title}". As of today, it's live in ${b.name}.`,
    ...(what.length ? ["", ...(what.length > 1 ? ["What's new", ...what.map((w) => `- ${w}`)] : what)] : []),
    ...(also ? ["", also] : []),
    ...(rank ? ["", rank] : []),
    "",
    `See what's new: ${cta}`,
    ...(site ? [`${site[0]}: ${site[1]}`] : []),
    "",
    "Thanks for telling us what you needed.",
    `${x.by ? `${x.by}, ` : "The team at "}${b.name}`,
  ].map(plain);

  return card(c, {
    kind: "shipped",
    subject: `It’s live: ${x.item.title}`,
    preheader: rank && x.rank!.n <= 10 ? "You were one of the first to ask. Here’s what changed, and a thank-you." : "Here’s what changed, and a thank-you.",
    head: { eyebrow: done?.label ?? "Shipped", when: dayMonth(new Date()), title: "You asked for it. It’s live." },
    body,
    text: text.join("\n"),
    to: x.to,
    foot: { why: why(b, x.reason, x.item.title), ...UPDATES },
    list: `Updates on “${x.item.title}”`,
  });
}

/* ---------- It's on the roadmap ---------- */

/** An item's target for the email: "Q1 2027" in the band, "the first quarter of 2027" in the sentence. */
export function mailTarget(kind: "none" | "soon" | "month" | "quarter", value: string | null): PlannedInput["target"] {
  if (kind === "soon") return { short: "Soon", long: "soon", soon: true };
  if (kind === "month" && value && /^\d{4}-\d{2}$/.test(value)) {
    const m = Number(value.slice(5)) - 1;
    if (m < 0 || m > 11) return null;
    const label = `${MONL[m]} ${value.slice(0, 4)}`;
    return { short: label, long: label, soon: false };
  }
  if (kind === "quarter" && value && /^\d{4}-Q[1-4]$/.test(value)) {
    const q = Number(value.slice(-1));
    return { short: `Q${q} ${value.slice(0, 4)}`, long: `the ${["first", "second", "third", "fourth"][q - 1]} quarter of ${value.slice(0, 4)}`, soon: false };
  }
  return null;
}

export type PlannedInput = {
  to: MailTo;
  reason: Reason;
  item: { title: string; description: string; url: string };
  /** The status it's in now (its label and kind light up the track). */
  status: { label: string; kind: "backlog" | "planned" | "progress" | "done" };
  /** "Q1 2027" / "the first quarter of 2027", or null. */
  target: { short: string; long: string; soon: boolean } | null;
  /** The team's note when they accepted it, if they wrote one. */
  note: { text: string; by: string | null } | null;
};

export function plannedEmail(b: MailBoard, x: PlannedInput): BuiltMail {
  const st = b.statuses.find((s) => s.kind === x.status.kind);
  const c = new Paint(b, st?.color ?? "violet");
  const aim = x.target ? (x.target.soon ? ` The ${b.name} team is aiming to ship it soon.` : ` The ${b.name} team is aiming for ${x.target.long}.`) : "";
  const asked = x.reason === "posted" ? "which you suggested" : "which you voted for";
  const desc = excerpt(x.item.description, 260);
  const body =
    p(c, esc(hi(x.to.name))) +
    p(c, `Good news: <b>${esc(x.item.title)}</b>, ${asked}, is now planned.${esc(aim)}`) +
    box(
      c,
      `<b style="display:block;font-size:17px;line-height:24px">${esc(x.item.title)}</b>` +
        (desc ? `<p style="margin:6px 0 0;font-size:15px;line-height:22px">${esc(desc)}</p>` : "") +
        track(c, x.status.kind),
      "padding:16px 18px",
    ) +
    (x.note ? p(c, `<i>“${esc(x.note.text)}”</i>${x.note.by ? ` &mdash; ${esc(x.note.by)}` : ""}`) : "") +
    p(c, "Dates can move. If they do, the roadmap shows it first.", true) +
    button(c, "Follow it on the roadmap", x.item.url) +
    p(c, "We’ll email you once more, the day it ships.", true);
  const text = [
    hi(x.to.name),
    "",
    `Good news: "${x.item.title}", ${asked}, is now planned.${aim}`,
    ...(desc ? ["", desc] : []),
    ...(x.note ? ["", `"${x.note.text}"${x.note.by ? ` - ${x.note.by}` : ""}`] : []),
    "",
    "Dates can move. If they do, the roadmap shows it first.",
    "",
    `Follow it on the roadmap: ${x.item.url}`,
    "",
    "We'll email you once more, the day it ships.",
  ].map(plain);
  return card(c, {
    kind: "planned",
    subject: `It’s on the roadmap: ${x.item.title}`,
    preheader: x.target && !x.target.soon ? `Planned for ${x.target.long}. We’ll email you again the day it ships.` : "We’ll email you again the day it ships.",
    head: { eyebrow: x.status.label, when: x.target?.short ?? null, title: "It’s on the roadmap" },
    body,
    text: text.join("\n"),
    to: x.to,
    foot: { why: why(b, x.reason, x.item.title), ...UPDATES },
    list: `Updates on “${x.item.title}”`,
  });
}

/* ---------- Under review ---------- */

export type ReviewInput = { to: MailTo; reason: Reason; request: { title: string; url: string } };

export function reviewEmail(b: MailBoard, x: ReviewInput): BuiltMail {
  const c = new Paint(b, "amber");
  const body =
    p(c, esc(hi(x.to.name))) +
    p(
      c,
      `The ${esc(b.name)} team is taking a proper look at <b>${esc(x.request.title)}</b>: how much work it is, and how it fits with what’s already planned.`,
    ) +
    p(c, "It isn’t on the roadmap yet, and you’ll hear from us either way.") +
    box(c, `<b>Can you help?</b> Votes show the team how many people need this. If someone you know does too, send them the link.`) +
    button(c, "See the request", x.request.url);
  const text = [
    hi(x.to.name),
    "",
    `The ${b.name} team is taking a proper look at "${x.request.title}": how much work it is, and how it fits with what's already planned.`,
    "",
    "It isn't on the roadmap yet, and you'll hear from us either way.",
    "",
    "Can you help? Votes show the team how many people need this. If someone you know does too, send them the link.",
    "",
    `See the request: ${x.request.url}`,
  ].map(plain);
  return card(c, {
    kind: "review",
    subject: `We’re looking into it: ${x.request.title}`,
    preheader: `No promises yet. The ${b.name} team is sizing it up.`,
    head: { eyebrow: "Under review", title: "We’re taking a proper look" },
    body,
    text: text.join("\n"),
    to: x.to,
    foot: { why: why(b, x.reason, x.request.title), ...UPDATES },
    list: `Updates on “${x.request.title}”`,
  });
}

/* ---------- Not for now ---------- */

export type DeclinedInput = { to: MailTo; reason: Reason; request: { title: string; url: string; created: Date }; text: string; by: string | null };

export function declinedEmail(b: MailBoard, x: DeclinedInput): BuiltMail {
  const c = new Paint(b, "gray");
  const month = MONL[x.request.created.getUTCMonth()];
  const youDid = x.reason === "posted" ? `You suggested <b>${esc(x.request.title)}</b> back in ${month}.` : `You voted for <b>${esc(x.request.title)}</b>.`;
  const youDidT = x.reason === "posted" ? `You suggested "${x.request.title}" back in ${month}.` : `You voted for "${x.request.title}".`;
  const sig = x.by ? `${x.by}, ${b.name}` : `The ${b.name} team`;
  const quote = esc(x.text).replace(/\n+/g, "<br>");
  const body =
    p(c, esc(hi(x.to.name))) +
    p(c, `${youDid} The ${esc(b.name)} team has decided not to plan it for now, and wanted to tell you why:`) +
    box(
      c,
      `<div style="font-size:16px;line-height:25px">“${quote}”<div style="margin-top:12px;font-size:14px;line-height:20px;font-weight:600">${esc(sig)}</div></div>`,
    ) +
    p(c, "Your request stays on the board, marked Not for now, so anyone can still find it and add their voice.") +
    button(c, "See your request", x.request.url, { tonal: true });
  const text = [
    hi(x.to.name),
    "",
    `${youDidT} The ${b.name} team has decided not to plan it for now, and wanted to tell you why:`,
    "",
    ...x.text.split(/\n+/).map((l, i, all) => `  ${i === 0 ? '"' : ""}${l}${i === all.length - 1 ? '"' : ""}`),
    `  ${sig}`,
    "",
    "Your request stays on the board, marked Not for now, so anyone can still find it and add their voice.",
    "",
    `See your request: ${x.request.url}`,
  ].map(plain);
  return card(c, {
    kind: "declined",
    subject: `About your idea: ${x.request.title}`,
    preheader: `It isn’t a fit for ${b.name} right now. Here’s the team’s note.`,
    head: { eyebrow: "Not for now", title: "Not for now, and here’s why" },
    body,
    text: text.join("\n"),
    to: x.to,
    foot: { why: why(b, x.reason, x.request.title), ...UPDATES },
    list: `Updates on “${x.request.title}”`,
  });
}

/* ---------- Merged ---------- */

export type MergedInput = {
  to: MailTo;
  reason: Reason;
  from: { title: string };
  into: { title: string; url: string; status: string; votes: number };
};

export function mergedEmail(b: MailBoard, x: MergedInput): BuiltMail {
  const c = new Paint(b, "violet");
  const line = c.r("line");
  const old =
    `<td${c.st({ bd: line, fg: c.r("sub") }, "border:1px solid;border-radius:20px;padding:14px 16px;vertical-align:middle", "m-stack")}>` +
    `<b${c.st({ fg: c.r("ink") }, "display:block;font-size:16px;line-height:22px;text-decoration:line-through")}>${esc(x.from.title)}</b>` +
    `<span style="display:block;font-size:13px;line-height:18px;margin-top:4px">${x.reason === "posted" ? "Your request" : "The request you voted for"}</span></td>`;
  const arrow = `<td${c.st({ fg: c.r("sub") }, "width:44px;text-align:center;vertical-align:middle;font-size:22px", "m-arr")}><span class="m-hide">&rarr;</span><span class="m-show" style="display:none;max-height:0;overflow:hidden">&darr;</span></td>`;
  const tint = c.r("tint");
  const nu =
    `<td${c.bgcolor(tint)}${c.st({ bg: tint, fg: c.r("tink") }, "border-radius:20px;padding:14px 16px;vertical-align:middle", "m-stack")}>` +
    `<b style="display:block;font-size:16px;line-height:22px">${esc(x.into.title)}</b>` +
    `<span style="display:block;font-size:13px;line-height:18px;margin-top:4px">${esc(x.into.status)} &middot; ${plural(x.into.votes, "vote")}</span></td>`;
  const body =
    p(c, esc(hi(x.to.name))) +
    p(
      c,
      `${x.reason === "posted" ? `Your request <b>${esc(x.from.title)}</b>` : `You voted for <b>${esc(x.from.title)}</b>. It`} asks for the same thing as <b>${esc(x.into.title)}</b>, so the ${esc(b.name)} team merged them. Your vote came along.`,
    ) +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 20px;border-collapse:separate"><tr>${old}${arrow}${nu}</tr></table>` +
    p(c, "One idea in one place means every vote counts towards the same thing.") +
    button(c, `See ${esc(x.into.title)}`, x.into.url) +
    p(c, `From now on you’ll get updates about ${esc(x.into.title)} instead.`, true);
  const text = [
    hi(x.to.name),
    "",
    `${x.reason === "posted" ? `Your request "${x.from.title}"` : `You voted for "${x.from.title}". It`} asks for the same thing as "${x.into.title}", so the ${b.name} team merged them. Your vote came along.`,
    "",
    `  ${x.from.title}  ->  ${x.into.title} (${x.into.status}, ${plural(x.into.votes, "vote")})`,
    "",
    "One idea in one place means every vote counts towards the same thing.",
    "",
    `See ${x.into.title}: ${x.into.url}`,
    "",
    `From now on you'll get updates about ${x.into.title} instead.`,
  ].map(plain);
  return card(c, {
    kind: "merged",
    subject: `Your idea joined a bigger one: ${x.into.title}`,
    preheader: `“${x.from.title}” is now part of ${x.into.title}, and your vote came with it.`,
    head: { eyebrow: "Merged", title: "Your idea joined a bigger one" },
    body,
    text: text.join("\n"),
    to: x.to,
    foot: { why: why(b, x.reason, x.from.title), ...UPDATES },
    list: `Updates on “${x.into.title}”`,
  });
}

/* ---------- Confirm your email ---------- */

export type ConfirmInput = {
  action: "vote" | "post" | "subscribe" | "signin";
  /** What they voted for or posted, when there's a title. */
  title?: string | null;
  url: string;
  code: string;
  minutes: number;
};

const CONFIRM = {
  vote: { subject: "Confirm your email to vote", title: "One tap and your vote counts", button: "Confirm my vote", done: "your vote counts" },
  post: { subject: "Confirm your email to post your idea", title: "One tap and your idea is posted", button: "Confirm and post", done: "your idea is posted" },
  subscribe: {
    subject: "Confirm your email to get the changelog",
    title: "One tap and you’re subscribed",
    button: "Confirm and subscribe",
    done: "you’ll get the changelog",
  },
  signin: { subject: "Your sign-in code", title: "Confirm it’s you", button: "Confirm it’s me", done: "you’re signed in" },
} as const;

/** Asked for, so no List-Unsubscribe: only the code, the link, and "ignore this if it wasn't you". */
export function confirmEmail(b: MailBoard, x: ConfirmInput): BuiltMail {
  const c = new Paint(b, "brand");
  const k = CONFIRM[x.action];
  const code = `${x.code.slice(0, 3)} ${x.code.slice(3)}`;
  const what =
    x.action === "vote" && x.title
      ? `You voted for <b>${esc(x.title)}</b> on ${esc(b.name)}’s roadmap.`
      : x.action === "post" && x.title
        ? `You posted <b>${esc(x.title)}</b> on ${esc(b.name)}’s board.`
        : x.action === "post"
          ? `You posted an idea on ${esc(b.name)}’s board.`
          : x.action === "subscribe"
            ? `You asked for ${esc(b.name)}’s changelog by email.`
            : `Someone (hopefully you) asked to sign in to ${esc(b.name)}’s board.`;
  // The text part: no tags, and HTML entities turned back into characters ("&amp;" → "&").
  const whatT = what
    .replace(/<\/?b>/g, '"')
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)))
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/’/g, "'");
  const confirm = `Confirm it’s your address and ${k.done}.`;
  const tint = c.r("tint");
  const body =
    p(c, `${what} ${esc(confirm)}`) +
    button(c, k.button, x.url) +
    p(c, "Or type this code on the page:", true) +
    `<div${c.bgcolor(tint)}${c.st({ bg: tint, fg: c.r("tink") }, "margin:4px 0 10px;padding:14px 10px;border-radius:16px;text-align:center;font-size:36px;line-height:44px;font-weight:700;letter-spacing:8px;font-variant-numeric:tabular-nums", "m-code")}>${code}</div>` +
    p(c, `The button and the code work once, for ${x.minutes} minutes.`, true) +
    rule(c) +
    p(c, "Didn’t ask for this? Ignore this email. Nothing happens, and your address isn’t added to anything.", true);
  const text = [
    `${whatT} ${confirm}`,
    "",
    `${k.button}: ${x.url}`,
    "",
    `Or type this code on the page: ${code}`,
    "",
    `The link and the code work once, for ${x.minutes} minutes.`,
    "",
    "Didn't ask for this? Ignore this email. Nothing happens, and your address isn't added to anything.",
  ].map(plain);
  return card(c, {
    kind: "confirm",
    subject: x.action === "signin" ? `Your sign-in code for ${b.name}: ${code}` : k.subject,
    preheader: `Your code is ${code}. It works for ${x.minutes} minutes.`,
    head: { eyebrow: "Confirm your email", title: k.title },
    body,
    text: text.join("\n"),
    to: null,
    foot: { why: `Sent because this address was typed on ${b.host}.` },
  });
}

/* ---------- New changelog post ---------- */

export type PostInput = {
  to: MailTo;
  post: { title: string; version: string | null; body: string; tags: NoteTag[]; tone: Swatch; date: Date; url: string };
  /** Roadmap items it ships, with how many people asked. */
  closes: { title: string; url: string; votes: number }[];
  /** Links to switch to the weekly digest (the preferences page). */
  weekly: string;
};

function postBlocks(c: Paint, body: string) {
  const { prose, notes } = parsePostBody(body);
  let html = "";
  const text: string[] = [];
  for (const block of prose) {
    if (block.kind === "p") {
      html += p(c, inlineHtml(c, parseInline(block.text)));
      text.push(inlinePlain(c.board, parseInline(block.text)), "");
    } else {
      html += checks(
        c,
        block.items.map((i) => inlineHtml(c, parseInline(i))),
      );
      text.push(...block.items.map((i) => `- ${inlinePlain(c.board, parseInline(i))}`), "");
    }
  }
  if (notes.length) {
    html +=
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px">` +
      notes
        .map((n) => {
          const tag = n.tag ? TAG[n.tag] : null;
          return `<tr><td style="width:92px;padding:0 0 8px;vertical-align:top">${tag ? chip(c, tag.label, tag.tone) : ""}</td><td style="padding:0 0 8px;vertical-align:top;font-size:15px;line-height:22px">${inlineHtml(c, parseInline(n.text))}</td></tr>`;
        })
        .join("") +
      `</table>`;
    text.push(...notes.map((n) => `- ${n.tag ? `${TAG[n.tag].label}: ` : ""}${inlinePlain(c.board, parseInline(n.text))}`), "");
  }
  return { html, text };
}

/** The release notes of a post as short lines, for the "Your idea shipped" checklist. */
export function postNotes(body: string): string[] {
  return parsePostBody(body).notes.map((n) => inlineText(parseInline(n.text)));
}

export function postEmail(b: MailBoard, x: PostInput): BuiltMail {
  const c = new Paint(b, x.post.tone);
  const blocks = postBlocks(c, x.post.body);
  const closes = x.closes
    .map((i) => `${link(c, esc(i.title), i.url, "sub")}${i.votes > 1 ? `, which ${plural(i.votes, "person", "people")} asked for` : ""}`)
    .join("; ");
  const closesT = x.closes.map((i) => `"${i.title}"${i.votes > 1 ? `, which ${plural(i.votes, "person", "people")} asked for` : ""}`).join("; ");
  const name = x.post.version ? `${b.name} ${x.post.version}` : b.name;
  const body = blocks.html + (closes ? p(c, `Closes ${closes}.`, true) : "") + button(c, "Read it on the changelog", x.post.url);
  const first = parsePostBody(x.post.body).prose.find((p) => p.kind === "p");
  const text = [
    `${name}: ${x.post.title}`,
    longDay(x.post.date),
    "",
    ...blocks.text,
    ...(closesT ? [`Closes ${closesT}.`, ""] : []),
    `Read it on the changelog: ${x.post.url}`,
  ].map(plain);
  return card(c, {
    kind: "post",
    subject: `${name}: ${x.post.title}`,
    preheader: first ? excerpt(inlineText(parseInline(first.text)), 140) : `What’s new in ${b.name}.`,
    head: { eyebrow: x.post.version ? `v${x.post.version}` : "New", when: longDay(x.post.date), title: x.post.title },
    body,
    text: text.join("\n"),
    to: x.to,
    foot: {
      why: `You’re getting this because you subscribed to ${b.name}’s changelog on ${b.host}.`,
      unsubscribe: "Unsubscribe",
      swap: ["Get a weekly digest instead", x.weekly],
      preferences: true,
    },
    list: `${b.name} changelog`,
  });
}

/* ---------- Weekly digest ---------- */

export type DigestInput = {
  to: MailTo;
  from: Date;
  until: Date;
  posts: { title: string; body: string; tags: NoteTag[]; tone: Swatch; date: Date; url: string; version: string | null }[];
  /** The preferences page, to switch to every post. */
  every: string;
};

export function digestEmail(b: MailBoard, x: DigestInput): BuiltMail {
  const c = new Paint(b, "brand");
  const range = dayRange(x.from, x.until);
  const line = c.r("line");
  const rows = x.posts
    .map((post, i) => {
      const tone = c.sw(post.tone, 90, 30);
      const ink = c.sw(post.tone, 30, 90);
      const border = i ? "border-top:1px solid;" : "";
      const pad = i ? "padding:14px 0" : "padding:4px 0 14px";
      const tags = post.tags.map((t) => chip(c, TAG[t].label, TAG[t].tone, "sm")).join("&nbsp;");
      const thumb = `<div${c.st({ bg: tone, fg: ink }, "width:88px;height:88px;border-radius:18px;text-align:center;font-size:20px;line-height:88px;font-weight:800;letter-spacing:-0.02em", "m-thumb")}>${esc(post.version ? `v${post.version}` : "")}&nbsp;</div>`;
      return (
        `<tr><td${c.st({ bd: line }, `${border}${pad};width:104px;vertical-align:top`, "m-thc")}>${thumb}</td>` +
        `<td${c.st({ bd: line }, `${border}${pad};vertical-align:top`)}><div>${tags}${tags ? "&nbsp; " : ""}<span${c.st({ fg: c.r("sub") }, "font-size:13px")}>${dayMon(post.date)}</span></div>` +
        `<b style="display:block;font-size:17px;line-height:23px;margin-top:6px"><a href="${esc(post.url)}"${c.st({ fg: c.r("ink") }, "text-decoration:none")}>${esc(post.title)}</a></b>` +
        `<p${c.st({ fg: c.r("sub") }, "margin:4px 0 0;font-size:15px;line-height:22px")}>${esc(excerpt(post.body, 160))}</p></td></tr>`
      );
    })
    .join("");
  const changelog = `${b.origin}/changelog`;
  const body =
    p(c, `${esc(hi(x.to.name).replace(/,$/, ""))}, here’s what changed in ${esc(b.name)} this week.`) +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 12px">${rows}</table>` +
    button(c, "See the whole changelog", changelog);
  const text = [
    `${hi(x.to.name).replace(/,$/, "")}, here's what changed in ${b.name} this week (${range}).`,
    "",
    ...x.posts.flatMap((post) => [
      [post.tags.map((t) => TAG[t].label).join(", "), dayMon(post.date)].filter(Boolean).join(" · "),
      post.title,
      excerpt(post.body, 160),
      post.url,
      "",
    ]),
    `See the whole changelog: ${changelog}`,
  ].map(plain);
  const n = x.posts.length;
  const lead = x.posts[0]?.title ?? "";
  return card(c, {
    kind: "digest",
    subject: n > 1 ? `This week at ${b.name}: ${lead} and ${n - 1} more` : `This week at ${b.name}: ${lead}`,
    preheader: `${plural(n, "update")} from ${range}: ${list(x.posts.map((q) => q.title.charAt(0).toLowerCase() + q.title.slice(1)))}.`.slice(0, 160),
    head: { eyebrow: "Weekly digest", when: range, title: `This week at ${b.name}` },
    body,
    text: text.join("\n"),
    to: x.to,
    foot: {
      why: `You’re getting ${b.name}’s weekly digest because you subscribed on ${b.host}. It only comes when something shipped.`,
      unsubscribe: "Unsubscribe",
      swap: ["Get every post instead", x.every],
      preferences: true,
    },
    list: `${b.name} changelog`,
  });
}

/* ---------- Someone replied ---------- */

export type ReplyInput = {
  to: MailTo;
  reason: Reason;
  request: { title: string; url: string };
  reply: { text: string; by: string; at: Date };
  /** Set when replies to this email reach the team (the teammate's address). */
  replyTo: string | null;
};

export function replyEmail(b: MailBoard, x: ReplyInput): BuiltMail {
  const c = new Paint(b, "brand");
  const first = x.reply.by.split(/\s+/)[0] || x.reply.by;
  const yours = x.reason === "posted" ? "your request" : "the request";
  const at = `${dayMonth(x.reply.at)}, ${String(x.reply.at.getUTCHours()).padStart(2, "0")}:${String(x.reply.at.getUTCMinutes()).padStart(2, "0")} UTC`;
  const said = esc(x.reply.text).replace(/\n+/g, '</p><p style="margin:8px 0 0">');
  const body =
    p(c, esc(hi(x.to.name))) +
    p(c, `${esc(first)} from the ${esc(b.name)} team replied to ${yours} <b>${esc(x.request.title)}</b>:`) +
    box(
      c,
      `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:12px"><tr><td style="width:40px;vertical-align:middle">${avatar(c, x.reply.by)}</td>` +
        `<td style="padding-left:12px;vertical-align:middle;font-size:15px;line-height:22px"><b>${esc(x.reply.by)}</b> &middot; ${esc(b.name)} team<span${c.st({ fg: c.r("fsub") }, "display:block;font-size:14px")}>${esc(at)}</span></td></tr></table>` +
        `<p style="margin:0">${said}</p>`,
    ) +
    button(c, "See it on the board", x.request.url) +
    (x.replyTo ? p(c, `Replying to this email reaches the ${esc(b.name)} team directly. It won’t show on the board.`, true) : "");
  const text = [
    hi(x.to.name),
    "",
    `${first} from the ${b.name} team replied to ${yours} "${x.request.title}":`,
    "",
    `  ${x.reply.by}, ${b.name} team, ${at}`,
    ...x.reply.text.split(/\n+/).map((l, i, all) => `  ${i === 0 ? '"' : ""}${l}${i === all.length - 1 ? '"' : ""}`),
    "",
    `See it on the board: ${x.request.url}`,
    ...(x.replyTo ? ["", `Replying to this email reaches the ${b.name} team directly. It won't show on the board.`] : []),
  ].map(plain);
  return card(c, {
    kind: "reply",
    subject: `${first} from ${b.name} replied to your idea`,
    preheader: `“${excerpt(x.reply.text, 120)}”`,
    head: { eyebrow: "New reply", title: `${first} from ${b.name} replied` },
    body,
    text: text.join("\n"),
    to: x.to,
    foot: { why: why(b, x.reason, x.request.title), ...UPDATES },
    replyTo: x.replyTo,
    list: `Replies on “${x.request.title}”`,
  });
}

/* ---------- helpers ---------- */

/** "a, b and c". */
function list(xs: string[]) {
  return xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
}

function doneColor(b: MailBoard): Swatch {
  return b.statuses.find((s) => s.kind === "done")?.color ?? "green";
}
