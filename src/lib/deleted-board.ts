import * as z from "zod";

/**
 * What the "board deleted" screen (app/deleted, the cloud only) says about the board that just went: its name, the
 * address its public page had, the custom domain that was let go with it, and whether a Pro subscription was
 * stopped. Settings → Data → Delete puts it in a short-lived cookie for /deleted (`deleteBoard`), so nothing about the
 * board sits in a URL. The page reads it back through `readDeleted`; anything that doesn't fit is ignored, so a cookie
 * someone wrote by hand can only change what their own browser shows, as plain text.
 */

export const DELETED_COOKIE = "ductmap.deleted";
export const DELETED_PATH = "/deleted";
/** Long enough to reload the page or come back to the tab; the screen goes back to the admin after that. */
export const DELETED_SECONDS = 10 * 60;

// A host as Ductmap writes one (lower case, an optional port), never longer than DNS allows.
const host = z
  .string()
  .max(260)
  .regex(/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*(:\d{1,5})?$/);

const deleted = z.object({
  // Board names are at most 60 characters (Settings → General).
  // Control and bidirectional-override characters are dropped, so the name can't reorder the text around it.
  name: z
    .string()
    .transform((s) => s.replace(/[\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, "").trim())
    .pipe(z.string().min(1).max(60)),
  host,
  domain: host.nullable(),
  pro: z.boolean(),
});

export type DeletedBoard = z.infer<typeof deleted>;

/** The cookie's value, or null for something it couldn't show (the board is deleted all the same). Long names are cut. */
export function encodeDeleted(d: DeletedBoard): string | null {
  const r = deleted.safeParse({ ...d, name: d.name.trim().slice(0, 60) });
  return r.success ? JSON.stringify(r.data) : null;
}

export function readDeleted(raw: string | undefined): DeletedBoard | null {
  if (!raw || raw.length > 1000) return null;
  try {
    const r = deleted.safeParse(JSON.parse(raw));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}

/** A sample case for checking the screen without deleting a board: the person still has other boards, or that was their last. */
export type DeletedDemo = "others" | "last";

/**
 * `?demo=others` or `?demo=last` on /deleted shows DEMO_DELETED instead of the cookie's board. In development only
 * (`nodeEnv` is process.env.NODE_ENV): anything else, an unset one included, gets null and the real page.
 */
export function deletedDemo(sp: Record<string, string | string[] | undefined>, nodeEnv: string | undefined): DeletedDemo | null {
  if (nodeEnv !== "development") return null;
  const d = Array.isArray(sp.demo) ? sp.demo[0] : sp.demo;
  return d === "others" || d === "last" ? d : null;
}

/** The sample board for `?demo`: on Pro, with its own domain. */
export const DEMO_DELETED: DeletedBoard = { name: "Harbor", host: "harbor.ductmap.app", domain: "roadmap.harbor.app", pro: true };
