import "server-only";
import { and, eq, inArray, notInArray, sql } from "drizzle-orm";
import * as z from "zod";
import { db, schema } from "@/db";
import { settingsWithDefaults, type BoardSettings, type HeroArt } from "@/db/schema";
import { normalizeWebsite, patchOf, showWebsite, type Work } from "@/components/admin/settings/model";
import { badgeSetting } from "@/lib/badge";
import type { StatusKind, Tone } from "@/lib/view";
import { AdminError, logActivity, refreshFor, type ActionResult, type Actor, type Board } from "../admin";
import { savedWork } from "../admin-settings";
import { emailConfig, extras, mode, saveEmail, saveExtras } from "../instance";

/**
 * Board settings, shared by the admin's Save bar (`saveSettings` in src/app/admin/settings/actions.ts) and the agents'
 * `update_settings` MCP tool (src/lib/server/mcp). Each takes the `Actor` making the change, already checked by the
 * caller: an owner or admin in the admin; a key whose maker is one, for an agent.
 *
 * `saveSettings` is the one save path: the same zod checks, limits and plan rules, one transaction holding the board's
 * row, a line in the board's activity log naming what changed, and the board's caches refreshed. `updateSettings` is the agents' way in: a
 * small patch in the documented shape of `SettingsView`, laid over what's saved and handed to `saveSettings`. It
 * reaches display and behaviour settings only: never billing, domains, the address, the team, keys, the logo file,
 * email servers or AI keys.
 */

export const TONES = ["gray", "violet", "blue", "cyan", "green", "amber", "orange", "pink"] as const;
const ART = ["shapes", "status", "version", "none"] as const;

const generalInput = z.object({
  name: z.string().trim().min(1, "Add your product’s name.").max(60, "Keep the name under 60 characters."),
  tagline: z.string().trim().max(140, "Keep the tagline under 140 characters."),
  website: z.string().trim().max(300),
  logoUrl: z
    .string()
    .regex(/^\/uploads\/[0-9a-f-]{36}\.\w+$/)
    .nullable(),
  color: z.string().regex(/^#[0-9a-f]{6}$/i, "Pick a colour."),
  badge: z.boolean(),
  sections: z
    .object({ roadmap: z.boolean(), requests: z.boolean(), changelog: z.boolean() })
    .refine((s) => s.roadmap || s.requests || s.changelog, "Keep at least one part of your page on."),
});

const statusesInput = z
  .array(
    z.object({
      id: z.uuid(),
      label: z.string().trim().min(1, "Every status needs a name.").max(24, "Keep status names under 24 characters."),
      description: z.string().trim().max(80, "Keep the line under a status under 80 characters."),
      color: z.enum(TONES),
      hidden: z.boolean(),
    }),
  )
  .max(8);

const displayInput = z.object({ showBugs: z.boolean(), showVotes: z.boolean(), showFilterCounts: z.boolean() });

const areasInput = z.object({
  show: z.boolean(),
  list: z
    .array(z.object({ id: z.string().max(60), name: z.string().trim().min(1, "An area needs a name.").max(24, "Keep area names under 24 characters.") }))
    .max(100, "That’s a lot of areas. Keep it under 100.")
    .refine((l) => new Set(l.map((a) => a.name.toLowerCase())).size === l.length, "Two areas have the same name.")
    // Left out, the areas stay as they are and only `show` is saved.
    .optional(),
});

const requestsInput = z.object({
  whoCanPost: z.enum(["verified", "approve"]),
  suggestDuplicates: z.boolean(),
  duplicateMethod: z.enum(["keywords", "gemini"]),
  declineTemplates: z
    .array(
      z.object({
        name: z.string().trim().min(1, "Give every decline reason a name.").max(40, "Keep template names under 40 characters."),
        body: z.string().trim().min(1, "Every decline reason needs a message.").max(1000, "Keep decline messages under 1,000 characters."),
      }),
    )
    .max(20),
  // Optional, so a tab opened before this setting existed still saves; left out, the saved value stays.
  notifyTeam: z.boolean().optional(),
});

const changelogInput = z.object({
  digest: z.enum(["instant", "weekly"]),
  emailFooter: z.enum(["minimal", "links"]),
  defaultArt: z.enum(ART),
});

export const GEMINI_KEY = /^AIza[0-9A-Za-z_-]{20,}$/;

const aiInput = z.object({
  on: z.boolean(),
  dup: z.boolean(),
  draft: z.boolean(),
  summary: z.boolean(),
  key: z
    .string()
    .trim()
    .refine((k) => !k || GEMINI_KEY.test(k), "Gemini keys start with AIza."),
  removeKey: z.boolean(),
});

export const smtpInput = z.object({
  host: z.string().trim().min(1, "Add the SMTP server.").max(253),
  port: z.coerce.number().int().min(1, "Use a port between 1 and 65535.").max(65535, "Use a port between 1 and 65535."),
  security: z.enum(["starttls", "tls", "none"]),
  user: z.string().trim().max(254),
  password: z.string().max(1024),
  from: z.string().trim().min(3, "Add the address emails come from.").max(254),
});

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/* ---------- the save path ---------- */

/**
 * What a save takes: the parts of the working copy that changed. `areas.list` may be left out to change only whether
 * areas show (agents can't edit areas), so a list read earlier can't delete an area made since.
 */
export type SettingsPatchIn = Omit<Partial<Work>, "areas"> & { areas?: { show: boolean; list?: Work["areas"]["list"] } };

/**
 * Saves the parts of the working copy in `patch` (the admin sends only what changed). Returns the fresh saved copy
 * (new areas get their ids) and what changed, as paths into `SettingsView` ("requests.whoCanPost"), plus "logo",
 * "areas", "ai", "ai key" or "email server" for the admin-only parts. The board's activity log gets a line listing the
 * same.
 */
export async function saveSettings(actor: Actor, patch: SettingsPatchIn): Promise<ActionResult<{ saved: Work; changed: string[] }>> {
  const { saved, changed } = await save(actor, () => patch);
  return { ok: true, saved, changed };
}

/** The website as it's stored: with a scheme (https:// unless one is given) and no trailing slash. */
const storedWebsite = (v: string) => normalizeWebsite(v).replace(/\/$/, "");

/**
 * The website a working copy means. The form shows the saved address without its scheme, so that unchanged keeps
 * the saved one exactly (an http:// site stays http://); anything else is stored as typed, normalized.
 */
function websiteOf(typed: string, board: Pick<Board, "websiteUrl">): string | null {
  const t = typed.trim();
  if (t === showWebsite(board.websiteUrl)) return board.websiteUrl;
  return t ? storedWebsite(t) : null;
}

/**
 * The one save: in a transaction that holds the board's row, so saves of the same board (and other writes to its
 * settings) take turns, and each starts from what the one before it left. The lock is FOR NO KEY UPDATE, not FOR
 * UPDATE: it still makes writers of the row take turns, but lets the board's votes, requests and activity lines
 * (whose foreign keys take KEY SHARE on it) go ahead meanwhile, and so can't deadlock with them. The instance's
 * settings (AI key, email server) are read before it, so the transaction never waits for a second connection. `build` gets what's saved then and returns
 * the patch, or null to save nothing (no write, no activity line, no refresh). Returns the saved copy and the board
 * row it was read from.
 */
async function save(
  actor: Actor,
  build: (before: Work, board: Board) => SettingsPatchIn | null,
): Promise<{ saved: Work; board: Board; changed: string[] }> {
  const ex = await extras();
  const email = mode() === "self" ? await emailConfig() : null;
  const res = await db.transaction(async (tx) => {
    const [board] = await tx.select().from(schema.boards).where(eq(schema.boards.id, actor.board.id)).for("no key update");
    if (!board) throw new AdminError("This board is gone.");
    const before = await savedWork(board, tx, { smtp: false });
    const patch = build(before, board);
    if (!patch) return { board, before, after: null } as const;

    // A failed check names its field as `SettingsView` does (brandColor, statuses.done.label), for agents.
    const under = (...at: PropertyKey[]) => (path: PropertyKey[]) => [...at, ...path];
    const general = patch.general && parseAs(generalInput, patch.general, (p) => (p[0] === "color" ? ["brandColor", ...p.slice(1)] : p));
    const statuses =
      patch.statuses &&
      parseAs(statusesInput, patch.statuses, (p) => (typeof p[0] === "number" ? ["statuses", patch.statuses?.[p[0]]?.kind ?? p[0], ...p.slice(1)] : ["statuses", ...p]));
    const display = patch.display && parseAs(displayInput, patch.display, under("display"));
    const areas = patch.areas && parseAs(areasInput, patch.areas, (p) => (p[0] === "show" ? ["display", "showAreas"] : ["areas", ...p.slice(1)]));
    const requests = patch.requests && parseAs(requestsInput, patch.requests, under("requests"));
    const changelog = patch.changelog && parseAs(changelogInput, patch.changelog, (p) => (p[0] === "emailFooter" ? p : ["changelog", ...p]));
    const ai = patch.ai && parseAs(aiInput, patch.ai, under("ai"));
    const smtp = patch.smtp && parseAs(smtpInput, patch.smtp, under("smtp"));

    const website = general ? websiteOf(general.website, board) : board.websiteUrl;
    if (website && website !== board.websiteUrl && !z.url({ protocol: /^https?$/ }).safeParse(website).success)
      throw new AdminError("That website doesn’t look right. Try harbor.app or https://harbor.app.");
    // Free cloud boards always show the badge; hiding it is part of Pro.
    if (general && !general.badge && board.plan === "free" && badgeSetting(board)) throw new AdminError("Removing the “Made with Ductmap” badge comes with Pro.");

    const current = settingsWithDefaults(board.settings as Partial<BoardSettings>) as BoardSettings & { badge?: boolean; ai?: object };
    // Gemini can only find duplicates with a key: one in the environment, one saved, or the one being saved now.
    const method = requests?.duplicateMethod ?? current.requests.duplicateMethod;
    if (method === "gemini" && (patch.requests || patch.ai)) {
      const keyAfter = ai?.removeKey ? ex.gemini?.source === "env" : !!(ex.gemini || ai?.key);
      if (!keyAfter) throw new AdminError("Gemini needs an API key. Add one under AI, or use keyword match.");
    }
    if ((smtp || ai?.key || ai?.removeKey) && mode() !== "self") throw new AdminError("Email and AI keys are managed by Ductmap Cloud.");
    if (smtp && email?.source === "env") throw new AdminError("Email is set in the environment (SMTP_URL), so change it in .env.");

    const next: BoardSettings & { badge?: boolean; ai?: object } = { ...current };
    if (general) {
      next.sections = general.sections;
      next.badge = general.badge;
    }
    if (display) Object.assign(next, display);
    if (areas) next.showAreas = areas.show;
    if (requests) next.requests = { ...requests, notifyTeam: requests.notifyTeam ?? current.requests.notifyTeam };
    if (changelog) {
      next.emailFooter = changelog.emailFooter;
      next.changelog = { digest: changelog.digest, defaultArt: changelog.defaultArt };
    }
    if (ai) next.ai = { on: ai.on, dup: ai.dup, draft: ai.draft, summary: ai.summary };

    const [fresh] = await tx
      .update(schema.boards)
      .set({
        settings: next,
        ...(general && {
          name: general.name,
          tagline: general.tagline || null,
          websiteUrl: website,
          logoUrl: general.logoUrl,
          brandColor: general.color.toLowerCase(),
        }),
      })
      .where(eq(schema.boards.id, board.id))
      .returning();

    if (statuses) {
      const ids = (await tx.select({ id: schema.statuses.id }).from(schema.statuses).where(eq(schema.statuses.boardId, board.id))).map((s) => s.id);
      if (statuses.length !== ids.length || statuses.some((s) => !ids.includes(s.id))) throw new AdminError("The statuses changed somewhere else. Reload and try again.");
      for (const s of statuses) {
        await tx
          .update(schema.statuses)
          .set({ label: s.label, description: s.description || null, color: s.color, hidden: s.hidden })
          .where(and(eq(schema.statuses.id, s.id), eq(schema.statuses.boardId, board.id)));
      }
    }

    if (areas?.list) await saveAreas(tx, board.id, areas.list);

    const after = await savedWork(fresh, tx, { smtp: false });
    const changed = diffPaths(forDiff(settingsView(before, board)), forDiff(settingsView(after, fresh)));
    if (before.general.logoUrl !== after.general.logoUrl) changed.push("logo");
    if (JSON.stringify(before.areas.list) !== JSON.stringify(after.areas.list)) changed.push("areas");
    const flags = (w: Work) => JSON.stringify([w.ai.on, w.ai.dup, w.ai.draft, w.ai.summary]);
    if (flags(before) !== flags(after)) changed.push("ai");
    // The instance's parts are saved after the commit; the activity line waits for them (below).
    const later = [...(ai?.key || ai?.removeKey ? ["ai key"] : []), ...(smtp ? ["email server"] : [])];
    if (changed.length && !later.length) await logActivity(actor, null, "settings.saved", { changed }, tx);
    return { board: fresh, before, after, changed, later, ai, smtp };
  });
  // Nothing to save: what's there now, as `build` saw it.
  if (!res.after) return { saved: res.before, board: res.board, changed: [] };

  const { board, ai, smtp, changed, later } = res;
  // "boards": the host lookups (src/lib/board.ts) cache the board row, settings included.
  refreshFor(actor, "boards");
  if (later.length) {
    const done: string[] = [];
    try {
      if (ai && (ai.key || ai.removeKey)) {
        await saveExtras({ geminiKey: ai.key ? ai.key : null });
        done.push("ai key");
      }
      if (smtp) {
        const stored = (await emailConfig()).smtp;
        const password = smtp.password || (stored && stored.host === smtp.host && stored.user === smtp.user ? stored.password : "");
        await saveEmail({ provider: stored?.provider ?? "other", ...smtp, password });
      }
    } catch (error) {
      // The board's part and whatever of the instance's got saved; the line says only that, and never hides the error.
      const saved = [...changed, ...done];
      if (saved.length) await logActivity(actor, null, "settings.saved", { changed: saved }).catch((e) => console.error("[settings] activity line", e));
      throw error;
    }
    await logActivity(actor, null, "settings.saved", { changed: [...changed, ...later] });
  }
  // The email server's part comes from the instance, so it's read once that's saved.
  const saved = mode() === "self" ? { ...res.after, smtp: (await savedWork(board)).smtp } : res.after;
  return { saved, board, changed: [...changed, ...later] };
}

/** `schema.parse(value)`, with each issue's path rewritten by `at`. */
function parseAs<T>(schema: z.ZodType<T>, value: unknown, at: (path: PropertyKey[]) => PropertyKey[]): T {
  const r = schema.safeParse(value);
  if (r.success) return r.data;
  throw new z.ZodError(r.error.issues.map((i) => ({ ...i, path: at(i.path) })));
}

/**
 * Areas: the list is the new order. Saved ones keep their id (renamed, moved); ones missing from the list are deleted
 * (their items keep working, with no area); `new:` ones are created. Names are unique per board in any case, so kept
 * areas take a temporary name first and swaps like A↔B can't collide.
 */
async function saveAreas(tx: Tx, boardId: string, list: { id: string; name: string }[]) {
  const existing = await tx.select({ id: schema.areas.id }).from(schema.areas).where(eq(schema.areas.boardId, boardId));
  const ids = new Set(existing.map((a) => a.id));
  const kept = list.filter((a) => ids.has(a.id)).map((a) => a.id);
  for (const a of list) if (!a.id.startsWith("new:") && !ids.has(a.id)) throw new AdminError("An area changed somewhere else. Reload and try again.");

  await tx
    .delete(schema.areas)
    .where(kept.length ? and(eq(schema.areas.boardId, boardId), notInArray(schema.areas.id, kept)) : eq(schema.areas.boardId, boardId));
  if (kept.length) {
    await tx
      .update(schema.areas)
      .set({ name: sql`'~' || ${schema.areas.id}::text` })
      .where(and(eq(schema.areas.boardId, boardId), inArray(schema.areas.id, kept)));
  }
  for (const [position, a] of list.entries()) {
    if (ids.has(a.id)) await tx.update(schema.areas).set({ name: a.name, position }).where(and(eq(schema.areas.id, a.id), eq(schema.areas.boardId, boardId)));
    else await tx.insert(schema.areas).values({ boardId, name: a.name, position });
  }
}

/* ---------- what agents see and change ---------- */

/**
 * A board's settings as agents read them (`get_settings`) and patch them (`update_settings`): what Settings shows,
 * defaults filled in, and nothing secret. Every field can be patched except three that only describe: each status's
 * `id` and `kind` (which name it in a patch), and `badgeShows`. A patch may repeat them unchanged, so what
 * get_settings returns can go back as it is.
 */
export type SettingsView = {
  name: string;
  tagline: string;
  /** The product's own website, linked from the page. Null when there's none. */
  website: string | null;
  /** The colour the page's whole palette comes from, as #rrggbb. */
  brandColor: string;
  /** The board's choice for "Made with Ductmap" at the bottom of the page. */
  badge: boolean;
  /** Whether the badge actually shows: always on Free, whatever `badge` says. */
  badgeShows: boolean;
  sections: { roadmap: boolean; requests: boolean; changelog: boolean };
  display: { showVotes: boolean; showBugs: boolean; showAreas: boolean; showFilterCounts: boolean };
  requests: {
    whoCanPost: "verified" | "approve";
    notifyTeam: boolean;
    suggestDuplicates: boolean;
    duplicateMethod: "keywords" | "gemini";
    declineTemplates: { name: string; body: string }[];
  };
  changelog: { digest: "instant" | "weekly"; defaultArt: HeroArt };
  emailFooter: "minimal" | "links";
  statuses: { id: string; kind: StatusKind; label: string; description: string; color: Tone; hidden: boolean }[];
};

/**
 * `w` as agents see it, with text as it would be saved (trimmed, the website normalized), so a patch that only differs
 * in spaces or a website's spelling compares equal. `board` is the row `w` was read from.
 */
export function settingsView(w: Work, board: Pick<Board, "plan" | "websiteUrl">): SettingsView {
  const { roadmap, requests, changelog } = w.general.sections;
  return {
    name: w.general.name.trim(),
    tagline: w.general.tagline.trim(),
    website: websiteOf(w.general.website, board),
    brandColor: w.general.color.toLowerCase(),
    badge: w.general.badge,
    badgeShows: board.plan === "free" || w.general.badge,
    sections: { roadmap, requests, changelog },
    display: { showVotes: w.display.showVotes, showBugs: w.display.showBugs, showAreas: w.areas.show, showFilterCounts: w.display.showFilterCounts },
    requests: {
      whoCanPost: w.requests.whoCanPost,
      notifyTeam: w.requests.notifyTeam,
      suggestDuplicates: w.requests.suggestDuplicates,
      duplicateMethod: w.requests.duplicateMethod,
      declineTemplates: w.requests.declineTemplates.map((t) => ({ name: t.name.trim(), body: t.body.trim() })),
    },
    changelog: { digest: w.changelog.digest, defaultArt: w.changelog.defaultArt },
    emailFooter: w.changelog.emailFooter,
    statuses: w.statuses.map((s) => ({ id: s.id, kind: s.kind, label: s.label.trim(), description: s.description.trim(), color: s.color, hidden: s.hidden })),
  };
}

/** For comparing: statuses keyed by kind, so a change reads "statuses.planned.label", and without badgeShows (it follows badge). */
function forDiff(view: SettingsView) {
  const v: Partial<SettingsView> = { ...view };
  delete v.badgeShows;
  return { ...v, statuses: Object.fromEntries(view.statuses.map((s) => [s.kind, s])) };
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

/** The paths where `a` and `b` differ; a list that differs is one path. */
export function diffPaths(a: unknown, b: unknown, at = ""): string[] {
  if (isObj(a) && isObj(b)) return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((k) => diffPaths(a[k], b[k], at ? `${at}.${k}` : k));
  return JSON.stringify(a) === JSON.stringify(b) ? [] : [at];
}

const flag = z.boolean().optional();
const KINDS = ["backlog", "planned", "progress", "done"] as const;

/**
 * What `update_settings` takes: any part of `SettingsView`, nested parts partial too. Values are checked by the
 * admin's own rules once laid over what's saved; this only fixes the shape. Strict, so a field it can't change is
 * refused rather than dropped.
 */
export const SettingsPatch = z.strictObject({
  name: z.string().optional(),
  tagline: z.string().optional(),
  website: z.string().nullable().optional(),
  brandColor: z.string().optional(),
  badge: flag,
  badgeShows: flag,
  sections: z.strictObject({ roadmap: flag, requests: flag, changelog: flag }).optional(),
  display: z.strictObject({ showVotes: flag, showBugs: flag, showAreas: flag, showFilterCounts: flag }).optional(),
  requests: z
    .strictObject({
      whoCanPost: z.enum(["verified", "approve"]).optional(),
      notifyTeam: flag,
      suggestDuplicates: flag,
      duplicateMethod: z.enum(["keywords", "gemini"]).optional(),
      declineTemplates: z.array(z.strictObject({ name: z.string(), body: z.string() })).optional(),
    })
    .optional(),
  changelog: z.strictObject({ digest: z.enum(["instant", "weekly"]).optional(), defaultArt: z.enum(ART).optional() }).optional(),
  emailFooter: z.enum(["minimal", "links"]).optional(),
  statuses: z
    .array(
      z.strictObject({
        id: z.string(),
        kind: z.enum(KINDS).optional(),
        label: z.string().optional(),
        description: z.string().optional(),
        color: z.enum(TONES).optional(),
        hidden: flag,
      }),
    )
    .optional(),
});

/** Fields people ask an agent for that live elsewhere, and where. Named so the refusal says why. */
const ELSEWHERE = new Map<string, string>([
  ["slug", "The board’s address changes only in the admin, by its owner."],
  ["address", "The board’s address changes only in the admin, by its owner."],
  ["domain", "Custom domains are set up in the admin (Settings → Domain), by an owner or admin."],
  ["customDomain", "Custom domains are set up in the admin (Settings → Domain), by an owner or admin."],
  ["plan", "Plans and billing are in the admin (Settings → Plan & billing), for the owner only."],
  ["billing", "Plans and billing are in the admin (Settings → Plan & billing), for the owner only."],
  ["team", "The team is managed in the admin (Settings → Team)."],
  ["members", "The team is managed in the admin (Settings → Team)."],
  ["invites", "The team is managed in the admin (Settings → Team)."],
  ["owner", "Ownership is managed in the admin (Settings → Team)."],
  ["logo", "The logo is an uploaded file: change it in the admin (Settings → General)."],
  ["logoUrl", "The logo is an uploaded file: change it in the admin (Settings → General)."],
  ["keys", "Agent keys are managed in the admin (Settings → AI agents)."],
  ["ai", "AI features and their key are set in the admin (Settings → AI)."],
  ["smtp", "The email server is set in the admin (Settings → Email) or the server’s .env."],
  ["areas", "Areas are edited in the admin (Settings → Roadmap); showing them is display.showAreas."],
]);

/**
 * Refuses a patch with a field it can't change, naming the field and where it's changed instead. Looks at every
 * level for "__proto__", which zod would otherwise drop without a word.
 */
function checkFields(input: unknown) {
  if (!isObj(input)) return;
  const known = Object.keys(SettingsPatch.shape);
  for (const k of Object.keys(input)) {
    if (known.includes(k)) continue;
    throw new AdminError(`update_settings can’t change “${k}”. ${ELSEWHERE.get(k) ?? `It changes only: ${known.join(", ")}.`}`);
  }
  const proto = (x: unknown, at: string[]): string | null => {
    if (Array.isArray(x)) return x.reduce<string | null>((hit, v, i) => hit ?? proto(v, [...at, String(i)]), null);
    if (!isObj(x)) return null;
    for (const [k, v] of Object.entries(x)) {
      if (k === "__proto__") return [...at, k].join(".");
      const hit = proto(v, [...at, k]);
      if (hit) return hit;
    }
    return null;
  };
  const hit = proto(input, []);
  if (hit) throw new AdminError(`update_settings can’t change “${hit}”. get_settings shows every field it can.`);
}

/** Lays an agent's patch over the saved working copy. */
function applyPatch(saved: Work, p: z.output<typeof SettingsPatch>, plan: Board["plan"]): Work {
  const w = structuredClone(saved);
  const set = <T extends object>(into: T, from: Partial<T> | undefined) => {
    for (const [k, v] of Object.entries(from ?? {})) if (v !== undefined) (into as Record<string, unknown>)[k] = v;
  };
  if (p.name !== undefined) w.general.name = p.name;
  if (p.tagline !== undefined) w.general.tagline = p.tagline;
  if (p.website !== undefined) w.general.website = p.website ?? "";
  if (p.brandColor !== undefined) w.general.color = p.brandColor;
  if (p.badge !== undefined) w.general.badge = p.badge;
  set(w.general.sections, p.sections);
  if (p.display) {
    const { showAreas, ...rest } = p.display;
    set(w.display, rest);
    if (showAreas !== undefined) w.areas.show = showAreas;
  }
  set(w.requests, p.requests);
  set(w.changelog, p.changelog);
  if (p.emailFooter !== undefined) w.changelog.emailFooter = p.emailFooter;
  for (const s of p.statuses ?? []) {
    const id = s.id.trim();
    const hit = w.statuses.find((x) => x.id === id) ?? w.statuses.find((x) => x.kind === id.toLowerCase());
    if (!hit) throw new AdminError(`There’s no status “${s.id}” on this board. Use a status’s id or kind (${w.statuses.map((x) => x.kind).join(", ")}).`);
    if (s.kind !== undefined && s.kind !== hit.kind)
      throw new AdminError(`A status’s kind never changes: “${hit.label}” is ${hit.kind}. Change its label, description, color or hidden instead.`);
    set(hit, { label: s.label, description: s.description, color: s.color, hidden: s.hidden });
  }
  // badgeShows only describes; it may come back as it would be after the patch.
  const shows = plan === "free" || w.general.badge;
  if (p.badgeShows !== undefined && p.badgeShows !== shows)
    throw new AdminError(
      plan === "free" ? "The badge always shows on Free: removing it comes with Pro." : "badgeShows follows badge: set badge to show or hide the “Made with Ductmap” badge.",
    );
  return w;
}

/**
 * An agent's change to the settings: `input` is a partial `SettingsView`. Fields outside it are refused by name; the
 * patch is laid over what's saved inside the save's transaction (so two at once both land) and checked by the
 * admin's own rules. A patch that changes nothing writes nothing. Returns the settings after, and what changed.
 */
export async function updateSettings(actor: Actor, input: unknown): Promise<ActionResult<{ settings: SettingsView; changed: string[] }>> {
  checkFields(input);
  const parsed = SettingsPatch.safeParse(input);
  if (!parsed.success) {
    const extra = parsed.error.issues.find((i) => i.code === "unrecognized_keys");
    if (extra) throw new AdminError(`update_settings can’t change “${[...extra.path, extra.keys[0]].join(".")}”. get_settings shows every field it can.`);
    throw parsed.error;
  }
  const p = parsed.data;
  const r = await save(actor, (before, board) => {
    const work = applyPatch(before, p, board.plan);
    if (!diffPaths(forDiff(settingsView(before, board)), forDiff(settingsView(work, board))).length) return null;
    // Areas only ever show or hide here: their list isn't sent, so none can be deleted.
    const { areas, ...rest } = patchOf(work, before);
    return areas ? { ...rest, areas: { show: areas.show } } : rest;
  });
  return { ok: true, settings: settingsView(r.saved, r.board), changed: r.changed };
}

/** The settings as agents read them. Never reads the email server, so its password isn't decrypted. */
export async function readSettings(board: Board): Promise<SettingsView> {
  return settingsView(await savedWork(board, db, { smtp: false }), board);
}
