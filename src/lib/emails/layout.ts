/**
 * The Branded card every visitor email uses (prototypes/37-emails.html): the board's canvas, a white card whose top
 * is a colour band (logo, name, a chip, the headline), the body, then the footer under the card.
 *
 * Written the way email clients need it: nested `<table role="presentation">`, every colour inlined as a hex
 * computed from the board colour (src/lib/palette.ts), `bgcolor` on cells so colour survives image blocking,
 * bulletproof buttons (a padded link in a coloured cell), one 600px column. One `<style>` block adds what inline
 * styles can't: the dark palette for clients that honour `prefers-color-scheme` (Apple Mail, Outlook.com via
 * `[data-ogsc]`/`[data-ogsb]`) and a phone layout under 600px. Colours are picked so a client that inverts the
 * email itself (the Gmail app) still reads well.
 *
 * Shape art: 37 crops pre-rendered PNG shapes in the band. There's no image host for those yet, so the band draws its
 * shapes with cell backgrounds and rounded corners instead (Outlook for Windows squares them off). No images at all,
 * except the board's own logo when it has one.
 *
 * Pure string building with no server imports, so the admin's previews render exactly what's sent.
 */
import { badgeHref } from "@/lib/badge";
import { emailSwatch, emailTokens, type EmailRole, type EmailTokens, type Swatch } from "@/lib/palette";

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Curly quotes and apostrophes as plain ones, for the text/plain part. */
export const plain = (s: string) => s.replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/→/g, "->").replace(/–/g, "-");

/** The board as its emails show it. Everything here is already public. */
export type MailBoard = {
  name: string;
  slug: string;
  tagline: string | null;
  /** #rrggbb */
  color: string;
  /** Absolute URL of the uploaded logo, or null for the clover in the status colours. */
  logoUrl: string | null;
  /** Where links point: https://roadmap.harbor.app, https://harbor.ductmap.app or APP_URL. */
  origin: string;
  /** The origin without the scheme, for "on harbor.ductmap.app". */
  host: string;
  plan: "self" | "free" | "paid";
  footer: "minimal" | "links";
  websiteUrl: string | null;
  sections: { roadmap: boolean; requests: boolean; changelog: boolean };
  /** In board order. Hidden ones are left out of the progress track. */
  statuses: { kind: "backlog" | "planned" | "progress" | "done"; label: string; color: Swatch; hidden: boolean }[];
};

/** Who an email goes to, and their own links (a signed token each, see prefToken). */
export type MailTo = { name: string | null; unsubscribe: string; preferences: string };

export type BuiltMail = { subject: string; preheader: string; html: string; text: string; headers: Record<string, string> };

export const FONT = "'Google Sans Flex','Google Sans',Roboto,'Segoe UI','Helvetica Neue',Helvetica,Arial,sans-serif";

/* ---------- paint: inline light colours, plus a class that swaps in the dark one ---------- */

type Pair = readonly [light: string, dark: string];
type Paints = { bg?: Pair; fg?: Pair; bd?: Pair };

/**
 * Collects the dark-mode swaps an email needs. `st()` returns ` class="…" style="…"` with the light colours inline;
 * `css()` the matching dark rules, one class per (property, light, dark) triple.
 */
export class Paint {
  private rules = new Map<string, { cls: string; prop: "background-color" | "color" | "border-color"; dark: string }>();
  readonly A: { light: (t: number) => string; dark: (t: number) => string };
  readonly light: EmailTokens;
  readonly dark: EmailTokens;

  constructor(
    readonly board: MailBoard,
    accent: Swatch | "brand",
  ) {
    const t = emailTokens(board.color, accent);
    this.light = t.light;
    this.dark = t.dark;
    this.A = t.accent;
  }

  /** A role's light and dark values. */
  r(role: EmailRole): Pair {
    return [this.light[role], this.dark[role]];
  }

  /** A swatch's tones: `l` in light mode, `d` in dark. */
  sw(id: Swatch | "brand", l: number, d: number): Pair {
    const f = emailSwatch(id, this.board.color);
    return [f(l), f(d)];
  }

  /** The accent's tones. */
  a(l: number, d: number): Pair {
    return [this.A.light(l), this.A.dark(d)];
  }

  private cls(prop: "background-color" | "color" | "border-color", p: Pair) {
    if (p[0] === p[1]) return null;
    const key = `${prop}|${p[0]}|${p[1]}`;
    let rule = this.rules.get(key);
    if (!rule) {
      rule = { cls: `d${this.rules.size}`, prop, dark: p[1] };
      this.rules.set(key, rule);
    }
    return rule.cls;
  }

  /** ` class="…" style="…"` for an element: colours inline (light), dark swaps by class, then `extra` styles. */
  st(p: Paints, extra = "", classes = ""): string {
    const cls = [classes, p.bg && this.cls("background-color", p.bg), p.fg && this.cls("color", p.fg), p.bd && this.cls("border-color", p.bd)]
      .filter(Boolean)
      .join(" ");
    // Colours after `extra`, so a `border:1px solid` there doesn't reset the border colour.
    const style = [extra, p.bg && `background-color:${p.bg[0]}`, p.fg && `color:${p.fg[0]}`, p.bd && `border-color:${p.bd[0]}`].filter(Boolean).join(";");
    return `${cls ? ` class="${cls}"` : ""}${style ? ` style="${style}"` : ""}`;
  }

  /** `bgcolor` for a cell, so the colour survives clients that drop CSS backgrounds. */
  bgcolor(p: Pair) {
    return ` bgcolor="${p[0]}"`;
  }

  css(): string {
    const list = [...this.rules.values()];
    const dark = list.map((r) => `.${r.cls}{${r.prop}:${r.dark}!important}`).join("");
    const ogsc = list
      .filter((r) => r.prop === "color")
      .map((r) => `[data-ogsc] .${r.cls}{color:${r.dark}!important}`)
      .join("");
    const ogsb = list
      .filter((r) => r.prop === "background-color")
      .map((r) => `[data-ogsb] .${r.cls}{background-color:${r.dark}!important}`)
      .join("");
    return `@media (prefers-color-scheme:dark){${dark}}${ogsc}${ogsb}`;
  }
}

/* ---------- building blocks ---------- */

export function p(c: Paint, html: string, small = false) {
  return small ? `<p${c.st({ fg: c.r("sub") }, "margin:0 0 16px;font-size:14px;line-height:21px")}>${html}</p>` : `<p style="margin:0 0 16px">${html}</p>`;
}

export function link(c: Paint, label: string, href: string, role: EmailRole = "pri") {
  return `<a href="${esc(href)}"${c.st({ fg: c.r(role) }, "text-decoration:underline")}>${label}</a>`;
}

/** A bulletproof button, with an optional text link beside it. `tonal` is the quieter tint version. */
export function button(c: Paint, label: string, href: string, opts: { alt?: [string, string]; tonal?: boolean } = {}) {
  const bg = opts.tonal ? c.r("tint") : c.r("pri");
  const fg = opts.tonal ? c.r("tink") : c.r("onpri");
  const alt = opts.alt
    ? `<td style="width:18px"></td><td style="vertical-align:middle;font-size:15px;line-height:20px;font-weight:600">${link(c, esc(opts.alt[0]), opts.alt[1])}</td>`
    : "";
  return (
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 22px;border-collapse:separate"><tr>` +
    `<td${c.bgcolor(bg)}${c.st({ bg }, "border-radius:999px")}>` +
    `<a href="${esc(href)}"${c.st({ fg }, "display:inline-block;padding:14px 28px;text-decoration:none;font-weight:700;font-size:16px;line-height:20px;border-radius:999px")}>${label}</a>` +
    `</td>${alt}</tr></table>`
  );
}

/** A tinted box (a note, the reason, the code). */
export function box(c: Paint, html: string, extra = "") {
  return (
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 22px;border-collapse:separate"><tr>` +
    `<td${c.bgcolor(c.r("tint"))}${c.st({ bg: c.r("tint"), fg: c.r("tink") }, `border-radius:20px;padding:18px 20px;${extra}`)}>${html}</td></tr></table>`
  );
}

/** A list with round check bullets. Items are HTML. */
export function checks(c: Paint, items: string[]) {
  const bullet = `<div${c.st({ bg: c.r("fill"), fg: c.r("fink") }, "width:22px;height:22px;border-radius:11px;font-size:13px;line-height:22px;text-align:center;font-weight:700;margin-top:1px")}>&#10003;</div>`;
  return (
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 18px">` +
    items
      .map((t) => `<tr><td style="width:34px;padding:0 0 10px;vertical-align:top">${bullet}</td><td style="padding:0 0 10px;vertical-align:top">${t}</td></tr>`)
      .join("") +
    `</table>`
  );
}

/** A small pill label in a swatch's tones. */
export function chip(c: Paint, label: string, id: Swatch | "brand", size: "md" | "sm" = "md") {
  const pad = size === "sm" ? "padding:1px 8px;font-size:12px;line-height:18px" : "padding:2px 10px;font-size:13px;line-height:20px";
  return `<span${c.st({ bg: c.sw(id, 90, 30), fg: c.sw(id, 10, 90) }, `display:inline-block;${pad};border-radius:999px;font-weight:600;white-space:nowrap`)}>${esc(label)}</span>`;
}

/** Initials in a tinted circle (a teammate). */
export function avatar(c: Paint, name: string, id: Swatch | "brand" = "violet") {
  const initials =
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]!.toUpperCase())
      .join("") || "?";
  return `<div${c.st({ bg: c.sw(id, 90, 30), fg: c.sw(id, 20, 90) }, "width:40px;height:40px;border-radius:20px;text-align:center;font-size:14px;line-height:40px;font-weight:700")}>${esc(initials)}</div>`;
}

/** "Thanks…" then the teammate's initials, name and board. */
export function signature(c: Paint, line: string | null, name: string) {
  return (
    (line ? p(c, esc(line)) : "") +
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="width:40px;vertical-align:middle">${avatar(c, name)}</td>` +
    `<td style="padding-left:12px;vertical-align:middle;font-size:15px;line-height:22px">${esc(name)}<span${c.st({ fg: c.r("sub") }, "display:block;font-size:14px")}>${esc(c.board.name)}</span></td></tr></table>`
  );
}

export function rule(c: Paint) {
  return `<div${c.st({ bd: c.r("line") }, "border-top:1px solid;margin:24px 0;height:0;font-size:0;line-height:0")}>&nbsp;</div>`;
}

/** The board's statuses as a progress track, with `kind` lit. */
export function track(c: Paint, kind: string) {
  const sts = c.board.statuses.filter((s) => !s.hidden);
  const now = sts.findIndex((s) => s.kind === kind);
  const cells = sts.map((s, i) => {
    const bar = i < now ? c.r("fill") : i === now ? c.r("strong") : c.r("line");
    const pad = i === 0 ? "0 3px 0 0" : i === sts.length - 1 ? "0 0 0 3px" : "0 3px";
    return (
      `<td style="padding:${pad};text-align:center;vertical-align:top"><div${c.bgcolor(bar)}${c.st({ bg: bar }, "height:8px;border-radius:4px;font-size:0;line-height:0")}>&nbsp;</div>` +
      `<div${c.st({ fg: i === now ? c.r("ink") : c.r("sub") }, `padding-top:6px;font-size:12px;line-height:16px${i === now ? ";font-weight:700" : ""}`)}>${esc(s.label)}</div></td>`
    );
  });
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:14px 0 6px;table-layout:fixed"><tr>${cells.join("")}</tr></table>`;
}

/* ---------- the logo ---------- */

/** The board's logo: its upload, or four quarter leaves in the first four status colours (a clover), as cells. */
export function logo(c: Paint, size: number) {
  if (c.board.logoUrl)
    return `<img src="${esc(c.board.logoUrl)}" width="${size}" height="${size}" alt="" style="display:block;border:0;width:${size}px;height:${size}px;border-radius:${Math.round(size / 4)}px">`;
  const q = Math.round((size - 2) / 2);
  const R = Math.round(q / 2);
  const r = Math.max(1, Math.round(q / 9));
  const radii = [`${R}px ${R}px ${r}px ${R}px`, `${R}px ${R}px ${R}px ${r}px`, `${R}px ${r}px ${R}px ${R}px`, `${r}px ${R}px ${R}px ${R}px`];
  const leaf = (k: number) => {
    const s = c.board.statuses[k]?.color ?? "gray";
    const col = c.sw(s, 40, 80);
    return `<td width="${q}" height="${q}" style="width:${q}px;height:${q}px;padding:0"><div${c.st({ bg: col }, `width:${q}px;height:${q}px;border-radius:${radii[k]};font-size:0;line-height:0`)}></div></td>`;
  };
  return (
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;border-spacing:0"><tr>${leaf(0)}<td style="width:2px;font-size:0">&nbsp;</td>${leaf(1)}</tr>` +
    `<tr><td colspan="3" style="height:2px;font-size:0;line-height:0">&nbsp;</td></tr><tr>${leaf(2)}<td style="width:2px;font-size:0">&nbsp;</td>${leaf(3)}</tr></table>`
  );
}

/** Ductmap's mark (three bars) for "Made with Ductmap": the Bars logo at h = 4 px, one quarter is 1 px. */
function ductMark(c: Paint) {
  const bars: [number, number, Pair][] = [
    [10, 0, ["#5a3cf0", "#aca0fb"]],
    [11, 3, ["#f2a33a", "#f3bf48"]],
    [8, 0, ["#2e9b5a", "#82b97a"]],
  ];
  return (
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0">` +
    bars
      .map(
        ([w, x, col]) =>
          `<tr><td style="padding:0 0 1px ${x}px"><div${c.st({ bg: col }, `width:${w}px;height:4px;border-radius:2px;font-size:0;line-height:0`)}>&nbsp;</div></td></tr>`,
      )
      .join("") +
    `</table>`
  );
}

/* ---------- the card ---------- */

export type Head = { eyebrow: string; when?: string | null; title: string };

/** The band's shape art, drawn with cell backgrounds: a big shape cropped by the top-right corner, a dot and a pill. */
function bandArt(c: Paint) {
  const [b, a, d] = [c.a(80, 40), c.a(40, 80), c.a(99, 20)];
  return (
    `<td class="m-art" width="190" style="width:190px;vertical-align:top;border-top-right-radius:28px">` +
    `<table role="presentation" align="right" cellpadding="0" cellspacing="0" border="0"><tr><td${c.st({ bg: b }, "width:150px;height:118px;border-radius:0 28px 0 118px;font-size:0;line-height:0", "m-art-b")}>&nbsp;</td></tr></table>` +
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="clear:both"><tr><td style="padding:12px 0 0 34px"><div${c.st({ bg: a }, "width:16px;height:16px;border-radius:8px;font-size:0;line-height:0")}>&nbsp;</div></td></tr>` +
    `<tr><td style="padding:10px 0 0 64px"><div${c.st({ bg: d }, "width:72px;height:20px;border-radius:10px;font-size:0;line-height:0", "m-art-p")}>&nbsp;</div></td></tr></table>` +
    `</td>`
  );
}

function band(c: Paint, h: Head) {
  const fill = c.r("fill");
  const strong: Paints = { bg: c.r("strong"), fg: ["#ffffff", c.A.dark(20)] };
  const eyebrow =
    `<div style="margin-top:22px;font-size:14px;line-height:20px">` +
    `<span${c.st(strong, "display:inline-block;padding:2px 10px;border-radius:999px;font-size:13px;line-height:20px;font-weight:600;white-space:nowrap")}>${esc(h.eyebrow)}</span>` +
    (h.when ? `<span${c.st({ fg: c.r("fsub") }, "padding-left:8px")}>${esc(h.when)}</span>` : "") +
    `</div>`;
  const brand =
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="vertical-align:middle">${logo(c, 28)}</td>` +
    `<td style="padding-left:10px;vertical-align:middle;font-weight:700;font-size:17px;line-height:24px;white-space:nowrap">${esc(c.board.name)}</td></tr></table>`;
  return (
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"${c.bgcolor(fill)}${c.st({ bg: fill, fg: c.r("fink") }, "border-radius:28px 28px 0 0")}><tr>` +
    `<td class="m-bandt" style="padding:26px 0 30px 32px;vertical-align:top">${brand}${eyebrow}` +
    `<h1 class="m-h1" style="margin:10px 0 0;font-size:30px;line-height:36px;font-weight:700;letter-spacing:-0.01em;font-family:${FONT}">${esc(h.title)}</h1></td>` +
    `${bandArt(c)}</tr></table>`
  );
}

/* ---------- the footer ---------- */

export type Foot = {
  /** "You're getting this because…" */
  why: string;
  /** The unsubscribe link's label, when the email has one. */
  unsubscribe?: string;
  /** An extra link, like "Get a weekly digest instead". */
  swap?: [string, string];
  preferences?: boolean;
};

function boardLinks(b: MailBoard): [string, string][] {
  return [
    b.sections.roadmap ? (["Roadmap", `${b.origin}/`] as [string, string]) : null,
    b.sections.requests ? (["Requests", `${b.origin}/requests`] as [string, string]) : null,
    b.sections.changelog ? (["Changelog", `${b.origin}/changelog`] as [string, string]) : null,
    b.websiteUrl ? ([b.websiteUrl.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, ""), b.websiteUrl] as [string, string]) : null,
  ].filter((x): x is [string, string] => !!x);
}

const POWERED = (b: MailBoard) => badgeHref(b.slug);

function footer(c: Paint, to: MailTo | null, f: Foot) {
  const b = c.board;
  const sub = c.r("sub");
  const a = (label: string, href: string) => `<a href="${esc(href)}"${c.st({ fg: sub }, "text-decoration:underline")}>${esc(label)}</a>`;
  let h = "";
  if (b.footer === "links") {
    h +=
      `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:14px"><tr><td style="vertical-align:middle">${logo(c, 28)}</td>` +
      `<td style="padding-left:10px;vertical-align:middle;font-size:14px;line-height:20px"><b${c.st({ fg: c.r("ink") }, "display:block;font-size:15px")}>${esc(b.name)}</b>${b.tagline ? esc(b.tagline) : ""}</td></tr></table>` +
      `<p style="margin:0 0 12px;font-size:14px;line-height:22px;font-weight:600">${boardLinks(b)
        .map(([l, href]) => `<a href="${esc(href)}"${c.st({ fg: c.r("pri") }, "text-decoration:none;white-space:nowrap")}>${esc(l)}</a>`)
        .join("&nbsp;&nbsp; ")}</p>`;
  }
  h += `<p style="margin:0 0 8px">${esc(f.why)}</p>`;
  const links: string[] = [];
  if (to && f.unsubscribe) links.push(a(f.unsubscribe, to.unsubscribe));
  if (f.swap) links.push(a(f.swap[0], f.swap[1]));
  if (to && f.preferences) links.push(a("Email preferences", to.preferences));
  if (links.length) h += `<p style="margin:0 0 8px">${links.join(" &middot; ")}</p>`;
  if (b.plan === "free")
    h +=
      `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:14px"><tr><td style="vertical-align:middle">${ductMark(c)}</td>` +
      `<td style="padding-left:6px;vertical-align:middle;font-size:12px;line-height:16px"><a href="${POWERED(b)}"${c.st({ fg: sub }, "text-decoration:none")}>Made with Ductmap</a></td></tr></table>`;
  return `<tr><td${c.st({ fg: sub }, "padding:22px 32px 0;font-size:13px;line-height:20px", "m-foot")}>${h}</td></tr>`;
}

/** The text/plain footer, the same links as the HTML one. */
function footerText(b: MailBoard, to: MailTo | null, f: Foot) {
  let t = "\n-- \n";
  if (b.footer === "links")
    t += `${b.name}${b.tagline ? `, ${b.tagline}` : ""}\n${boardLinks(b)
      .map(([l, href]) => `${l}: ${href}`)
      .join("\n")}\n\n`;
  t += `${plain(f.why)}\n`;
  if (to && f.unsubscribe) t += `${f.unsubscribe}: ${to.unsubscribe}\n`;
  if (f.swap) t += `${f.swap[0]}: ${f.swap[1]}\n`;
  if (to && f.preferences) t += `Email preferences: ${to.preferences}\n`;
  if (b.plan === "free") t += `Made with Ductmap: ${POWERED(b)}\n`;
  return t;
}

const PHONE = [
  ".m-canvas{padding:12px 10px 24px!important}",
  ".m-bandt{padding:20px 0 22px 20px!important}",
  ".m-art{width:96px!important}",
  ".m-art-b{width:84px!important;height:84px!important;border-radius:0 28px 0 84px!important}",
  ".m-art-p{width:40px!important}",
  ".m-h1{font-size:25px!important;line-height:31px!important}",
  ".m-body{padding:22px 20px 24px!important}",
  ".m-foot{padding:18px 20px 0!important}",
  ".m-stack{display:block!important;width:auto!important}",
  ".m-arr{display:block!important;width:auto!important;padding:6px 0!important;text-align:left!important}",
  ".m-code{font-size:30px!important;letter-spacing:6px!important}",
  ".m-thumb{width:64px!important;height:64px!important;border-radius:14px!important}",
  ".m-thc{width:76px!important}",
  ".m-hide{display:none!important}",
  ".m-show{display:inline!important;max-height:none!important}",
].join("");

/**
 * The whole email: card, band, body, footer, the text part with the footer appended, and the headers. Visitor
 * emails that aren't asked for (all but the confirmation) carry one-click List-Unsubscribe.
 */
export function card(
  c: Paint,
  opts: {
    kind: string;
    subject: string;
    preheader: string;
    head: Head;
    body: string;
    text: string;
    to: MailTo | null;
    foot: Foot;
    replyTo?: string | null;
    list?: string;
  },
): BuiltMail {
  const card = c.r("card");
  const canvas = c.r("canvas");
  const pad = "&#847;&zwnj;&nbsp;".repeat(40);
  // Build the body first: every colour it uses registers its dark swap, and the <style> block comes last.
  const content =
    `<body${c.st({ bg: canvas, fg: c.r("ink") }, `margin:0;padding:0;-webkit-font-smoothing:antialiased;font-family:${FONT}`)}>` +
    `<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;opacity:0">${esc(opts.preheader)}${pad}</div>` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"${c.bgcolor(canvas)}${c.st({ bg: canvas })}><tr>` +
    `<td class="m-canvas" align="center" style="padding:32px 20px 36px">` +
    `<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;margin:0 auto;text-align:left;font-family:${FONT}">` +
    `<tr><td${c.bgcolor(card)}${c.st({ bg: card, fg: c.r("ink") }, "border-radius:28px;font-size:16px;line-height:24px")}>` +
    band(c, opts.head) +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td${c.st({ fg: c.r("ink") }, "padding:30px 32px 32px;font-size:16px;line-height:24px;font-family:" + FONT, "m-body")}>${opts.body}</td></tr></table>` +
    `</td></tr>` +
    footer(c, opts.to, opts.foot) +
    `</table><!--[if mso]></td></tr></table><![endif]--></td></tr></table></body></html>`;
  const html =
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><meta name="x-apple-disable-message-reformatting">` +
    `<title>${esc(opts.subject)}</title>` +
    `<style>:root{color-scheme:light dark;supported-color-schemes:light dark}body{margin:0;padding:0}table{border-collapse:collapse}img{border:0;display:block}` +
    `a{text-underline-offset:2px}${c.css()}@media (max-width:600px){${PHONE}}</style></head>` +
    content;

  const headers: Record<string, string> = {
    "Auto-Submitted": "auto-generated",
    "Feedback-ID": `${opts.kind}:${c.board.slug}:ductmap`,
  };
  if (opts.to && opts.foot.unsubscribe) {
    const mailto = opts.replyTo ? `, <mailto:${opts.replyTo}?subject=${encodeURIComponent("unsubscribe")}>` : "";
    headers["List-Unsubscribe"] = `<${opts.to.unsubscribe}>${mailto}`;
    headers["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click";
    const host = c.board.host.replace(/:\d+$/, "");
    headers["List-Id"] = `${quoteName(opts.list ?? `${c.board.name} updates`)} <${opts.kind}.${host}>`;
  }
  return { subject: opts.subject, preheader: opts.preheader, html, text: opts.text.replace(/\n+$/, "\n") + footerText(c.board, opts.to, opts.foot), headers };
}

const quoteName = (s: string) => `"${plain(s).replace(/["\\\r\n]/g, "")}"`;

/** A first name for "Hi Nadia,", or nothing ("Hi,"). Demo names like "Leo B." keep only "Leo". */
export function hi(name: string | null | undefined) {
  const first = name
    ?.trim()
    .split(/\s+/)[0]
    ?.replace(/[^\p{L}\p{M}'-]/gu, "");
  return first ? `Hi ${first},` : "Hi,";
}
