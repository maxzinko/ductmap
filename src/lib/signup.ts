/**
 * The rules behind cloud sign-up (/start, prototypes/31-onboarding.html), with no server or database code, so the
 * onboarding page, the server actions and the tests share one copy: what a board's link may be, which links are
 * reserved, what a saved draft looks like, and which status colours suit a brand colour.
 */
import { argbFromHex, Hct } from "@material/material-color-utilities";
import * as z from "zod";
import { DEFAULT_STATUSES } from "@/db/defaults";
import type { StatusKind, Tone } from "./view";

/* ---------- the board's link: <slug>.<ROOT_DOMAIN> ---------- */

export const SLUG_MIN = 3;
export const SLUG_MAX = 30;

/** 3 to 30 lowercase letters, digits or single dashes, not starting or ending with a dash. */
export function validSlug(v: string): boolean {
  return v.length >= SLUG_MIN && v.length <= SLUG_MAX && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v);
}

/**
 * What the link field keeps of what someone types: lowercase, spaces become dashes, anything else goes, dashes never
 * double up. A trailing dash stays while typing ("my-" on the way to "my-app").
 */
export function cleanSlugInput(raw: string): string {
  return raw
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[\s_.]+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-{2,}/g, "-")
    .replace(/^-+/, "")
    .slice(0, SLUG_MAX);
}

/** A first suggestion from the product's name: "Harbor Invoicing!" → "harbor-invoicing". Empty when nothing's left. */
export function slugFromName(name: string): string {
  return cleanSlugInput(name).replace(/-+$/, "");
}

/**
 * Subdomains nobody can sign up for: our own services, words that look official on a customer's page, and test
 * names. `roadmap` is Ductmap's own board; RESERVED_SLUG_OWNERS can hand a reserved word to one email.
 */
export const RESERVED_SLUGS: ReadonlySet<string> = new Set([
  "www", "app", "api", "admin", "roadmap", "docs", "help", "support", "status", "blog", "mail", "email", "ductmap",
  "static", "assets", "cdn", "auth", "login", "signup", "signin", "sign-in", "sign-up", "start", "billing", "dev",
  "test", "staging", "demo", "changelog", "account", "accounts", "dashboard", "settings", "security", "abuse",
  "postmaster", "hostmaster", "webmaster", "smtp", "imap", "pop", "ftp", "ns1", "ns2", "cname", "widget", "embed",
  "oauth", "sso", "invite", "uploads", "pricing", "about", "legal", "terms", "privacy", "careers", "jobs", "team",
  "internal", "localhost", "m", "mx", "ns", "ns3", "webmail", "www1", "www2", "mta-sts", "autodiscover", "autoconfig",
]);

/**
 * RESERVED_SLUG_OWNERS: "you@x.com:roadmap, ops@x.com:status". Entries that don't parse (no colon, an invalid
 * slug, no email) are skipped. Emails compare case-insensitively.
 */
export function parseReservedOwners(raw: string | undefined): Map<string, string> {
  const owners = new Map<string, string>();
  for (const part of (raw ?? "").split(",")) {
    const at = part.lastIndexOf(":");
    if (at < 0) continue;
    const email = part.slice(0, at).trim().toLowerCase();
    const slug = part.slice(at + 1).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+$/.test(email) || !validSlug(slug)) continue;
    owners.set(slug, email);
  }
  return owners;
}

export type SlugVerdict = "ok" | "invalid" | "reserved";

/** Whether `email` (null when signed out) may take `slug`, before asking the database whether it's free. */
export function slugRule(slug: string, email: string | null, owners: Map<string, string>): SlugVerdict {
  if (!validSlug(slug)) return "invalid";
  const owner = owners.get(slug);
  if (owner) return email && email.toLowerCase() === owner ? "ok" : "reserved";
  return RESERVED_SLUGS.has(slug) ? "reserved" : "ok";
}

/** Free-looking alternatives to a taken link, best first. The caller checks which are really free. */
export function slugAlternatives(slug: string, year = new Date().getFullYear()): string[] {
  const base = slug.replace(/-+$/, "").slice(0, SLUG_MAX - 8) || "my";
  const out = [`${base}-app`, `get${base}`, `${base}hq`, `${base}-roadmap`, `try${base}`, `${base}-${year}`, `${base}-team`, `${base}-io`];
  return [...new Set(out)].filter((x) => x !== slug && validSlug(x) && !RESERVED_SLUGS.has(x));
}

/* ---------- the draft: what /start keeps on the server until the board is made ---------- */

export const DRAFT_STEPS = ["website", "link", "statuses", "sections", "items", "account"] as const;
export type DraftStep = (typeof DRAFT_STEPS)[number];

/** Drafts are deleted a day after they're started. */
export const DRAFT_HOURS = 24;

/** The browser keeps the draft id here (and in the URL, so a link opened elsewhere still finds it). */
export const DRAFT_COOKIE = "ductmap_draft";

export const MAX_ITEMS = 40;

const UPLOAD = /^\/uploads\/[0-9a-f-]{36}\.(png|jpg|webp|gif|svg|ico)$/;
const KINDS = ["backlog", "planned", "progress", "done"] as const;
const label = (what: string) => z.string().trim().min(1, `Give ${what} a name.`).max(24, "Keep stage names under 24 characters.");

export const draftSchema = z
  .object({
    /** The furthest step reached, to pick up there after a reload or on another device. */
    step: z.enum(DRAFT_STEPS),
    site: z.object({
      url: z.url({ protocol: /^https?$/, error: "Use a full address, like https://harbor.app." }).max(500).nullable(),
      // Empty until the website step is done (a draft starts with the first fetch); the board needs one to be made.
      name: z.string().trim().max(60, "Keep the name under 60 characters."),
      tagline: z.string().trim().max(140, "Keep the tagline under 140 characters."),
      color: z.string().regex(/^#[0-9a-f]{6}$/, "Pick a colour."),
      logoUrl: z.string().regex(UPLOAD, "Upload the logo again.").nullable(),
    }),
    slug: z
      .string()
      .refine(validSlug, "Use 3 to 30 lowercase letters, numbers or single dashes.")
      .nullable(),
    statuses: z.object({ backlog: label("Backlog"), planned: label("Planned"), progress: label("In progress"), done: label("Shipped") }),
    hideBacklog: z.boolean(),
    sections: z
      .object({ roadmap: z.boolean(), requests: z.boolean(), changelog: z.boolean() })
      .refine((s) => s.roadmap || s.requests || s.changelog, "Keep at least one part on."),
    whoCanPost: z.enum(["verified", "approve"]),
    items: z
      .array(
        z.object({
          title: z.string().trim().min(1, "Give each item a title.").max(80, "Keep item titles under 80 characters."),
          type: z.enum(["feature", "bug"]),
          kind: z.enum(KINDS),
          sample: z.boolean(),
        }),
      )
      .max(MAX_ITEMS, `Add up to ${MAX_ITEMS} items here. The rest can wait for the admin.`),
  })
  .strict();

export type Draft = z.infer<typeof draftSchema>;
export type DraftItem = Draft["items"][number];

/** A grey seed: the preview stays colourless until the brand is known, so the fetch visibly brings the colour in. */
export const NEUTRAL_SEED = "#5f5e66";

export function emptyDraft(): Draft {
  return {
    step: "website",
    site: { url: null, name: "", tagline: "", color: NEUTRAL_SEED, logoUrl: null },
    slug: null,
    statuses: Object.fromEntries(DEFAULT_STATUSES.map((s) => [s.kind, s.label])) as Draft["statuses"],
    hideBacklog: false,
    sections: { roadmap: true, requests: true, changelog: true },
    whoCanPost: "verified",
    items: [],
  };
}

/** The order of the steps for this draft: no Roadmap, no Items step (items are roadmap items). */
export function stepOrder(sections: Draft["sections"]): (DraftStep | "live")[] {
  return [...DRAFT_STEPS.filter((s) => s !== "items" || sections.roadmap), "live"];
}

/* ---------- where sign-in comes back to ---------- */

/** OAuth and the magic link come back here; it makes the board and opens the live step. */
export function finishPath(draftId: string): string {
  return `/start/finish?d=${encodeURIComponent(draftId)}`;
}

/* ---------- colours ---------- */

/** Hues of the status swatches (HCT), to match a brand colour against. */
const SWATCH_HUE: Partial<Record<Tone, number>> = { violet: 292.4, blue: 256.4, cyan: 204.7, orange: 55, pink: 351.7 };

/**
 * Status colours that suit the brand: Planned takes the swatch nearest the brand's hue, the others keep the
 * defaults (In progress turns violet when Planned went orange, so the two never clash). Grey brands keep them all.
 */
export function tonesFor(color: string): Record<StatusKind, Tone> {
  const tones: Record<StatusKind, Tone> = { backlog: "gray", planned: "violet", progress: "amber", done: "green" };
  if (!/^#[0-9a-f]{6}$/i.test(color)) return tones;
  const hct = Hct.fromInt(argbFromHex(color));
  if (hct.chroma < 12) return tones;
  let best = Infinity;
  for (const [tone, hue] of Object.entries(SWATCH_HUE) as [Tone, number][]) {
    const d = 180 - Math.abs(Math.abs(hue - hct.hue) - 180);
    if (d < best) {
      best = d;
      tones.planned = tone;
    }
  }
  if (tones.planned === "orange") tones.progress = "violet";
  return tones;
}

/* ---------- sample items ---------- */

/** "Use sample data": a few generic items, so a new page isn't empty. They're ordinary items; delete them in the admin. */
export const SAMPLE_ITEMS: DraftItem[] = (
  [
    ["Dark mode", "feature", "progress"],
    ["Slack notifications", "feature", "progress"],
    ["Search is slow on big accounts", "bug", "progress"],
    ["Export to CSV", "feature", "planned"],
    ["Two-factor sign in", "feature", "planned"],
    ["Zapier integration", "feature", "planned"],
    ["Public API", "feature", "backlog"],
    ["Custom fields", "feature", "backlog"],
    ["Shared views", "feature", "backlog"],
    ["New onboarding checklist", "feature", "done"],
    ["Emails landing in spam", "bug", "done"],
  ] as const
).map(([title, type, kind]) => ({ title, type, kind, sample: true }));
