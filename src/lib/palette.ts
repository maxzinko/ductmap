/**
 * The page's colour tokens, generated from one brand colour.
 *
 * Material 3 dynamic colour, Vibrant scheme, 2021 colour spec, standard contrast: the same scheme prototype 29 was
 * tuned on (seed #5a3cf0). One deliberate tweak from 29: in light mode the secondary container (the selected piece of
 * every segmented control) is a step deeper than the M3 default (tone 87 instead of 90, text tone 21 instead of 30), so
 * the selected pill reads clearly on the tinted track.
 *
 * Two guards from prototype 31/39's palette solver, so any colour an owner picks looks right:
 * - Light primary tones get a chroma ceiling (36 at tone 90 and up, 48 from 80). Vibrant pushes chroma as far as
 *   sRGB allows, which is fine for violet but turns cyan, teal and green containers neon.
 * - A grey or black brand (chroma under 12) stays grey, and a muted one (under 40) stays fairly muted (chroma at most
 *   1.6× its own, and at least 36). Vibrant would otherwise push either to full strength.
 *
 * The per-status tonal palettes (gray, violet, …) don't depend on the brand and live in globals.css.
 */
import {
  argbFromHex,
  hexFromArgb,
  Hct,
  MaterialDynamicColors,
  SchemeNeutral,
  SchemeVibrant,
  TonalPalette,
} from "@material/material-color-utilities";

/** CSS custom property (without `--`) → M3 colour role. */
const ROLES = {
  surface: "surface",
  "s-lowest": "surfaceContainerLowest",
  "s-low": "surfaceContainerLow",
  "s-c": "surfaceContainer",
  "s-high": "surfaceContainerHigh",
  "s-highest": "surfaceContainerHighest",
  "on-s": "onSurface",
  "on-s-v": "onSurfaceVariant",
  outline: "outline",
  "outline-v": "outlineVariant",
  pri: "primary",
  "on-pri": "onPrimary",
  "pri-c": "primaryContainer",
  "on-pri-c": "onPrimaryContainer",
  "sec-c": "secondaryContainer",
  "on-sec-c": "onSecondaryContainer",
  "ter-c": "tertiaryContainer",
  "on-ter-c": "onTertiaryContainer",
  "inv-s": "inverseSurface",
  "inv-on-s": "inverseOnSurface",
  "inv-pri": "inversePrimary",
  err: "error",
  "err-c": "errorContainer",
  "on-err-c": "onErrorContainer",
} as const;

export type Token = keyof typeof ROLES;
export type Tokens = Record<Token, string>;

export const DEFAULT_BRAND = "#5a3cf0";

const HEX = /^#[0-9a-f]{6}$/i;

/** Below this chroma a brand colour counts as grey. */
const GREY = 12;

/** The chroma a light primary tone may have. */
const ceiling = (tone: number) => (tone >= 90 ? 36 : tone >= 80 ? 48 : Infinity);

function scheme(seed: string, dark: boolean): Tokens {
  const hct = Hct.fromInt(argbFromHex(seed));
  const grey = hct.chroma < GREY;
  const s = grey ? new SchemeNeutral(hct, dark, 0, "2021") : new SchemeVibrant(hct, dark, 0, "2021");
  const colors = new MaterialDynamicColors();
  const out = {} as Tokens;
  for (const [token, role] of Object.entries(ROLES) as [Token, (typeof ROLES)[Token]][]) {
    out[token] = hexFromArgb(colors[role]().getArgb(s));
  }
  if (!dark) {
    out["sec-c"] = hexFromArgb(s.secondaryPalette.tone(87));
    out["on-sec-c"] = hexFromArgb(s.secondaryPalette.tone(21));
  }
  // Re-make the primary-derived tokens at the same tones with the chroma limits applied.
  const primary = s.primaryPalette;
  const budget = grey || hct.chroma >= 40 ? primary.chroma : Math.max(hct.chroma * 1.6, 36);
  for (const token of ["pri", "on-pri", "pri-c", "on-pri-c", "inv-pri"] as const) {
    const tone = Hct.fromInt(argbFromHex(out[token])).tone;
    const max = Math.min(budget, ceiling(Math.round(tone)));
    if (primary.chroma > max) out[token] = hexFromArgb(TonalPalette.fromHueAndChroma(primary.hue, max).tone(tone));
  }
  return out;
}

/** Light and dark tokens for a brand colour. Anything that isn't #rrggbb falls back to the default violet. */
export function brandTokens(brandColor: string): { light: Tokens; dark: Tokens } {
  const seed = HEX.test(brandColor) ? brandColor : DEFAULT_BRAND;
  return { light: scheme(seed, false), dark: scheme(seed, true) };
}

const decl = (t: Tokens) =>
  Object.entries(t)
    .map(([k, v]) => `--${k}:${v}`)
    .join(";");

/** A stylesheet that overrides the default tokens in globals.css for this brand colour. */
export function brandCss(brandColor: string): string {
  const { light, dark } = brandTokens(brandColor);
  return `:root{${decl(light)}}:root[data-theme="dark"]{${decl(dark)}}`;
}

/* ---------- email colours (prototypes/37-emails.html) ---------- */

/** The status swatches emails tint with, as [hue, chroma] in HCT, harmonized towards the brand (as 37 does). */
const SWATCH = {
  gray: [239.2, 6.1],
  violet: [292.4, 48.2],
  blue: [256.4, 44.2],
  cyan: [204.7, 34],
  green: [145, 40.3],
  amber: [85.2, 47.9],
  orange: [55, 47.7],
  pink: [351.7, 44.3],
} as const;
export type Swatch = keyof typeof SWATCH;

/** A tone (0–100) of one hue, as #rrggbb. */
export type ToneFn = (tone: number) => string;

const sanitize = (h: number) => ((h % 360) + 360) % 360;
/** Rotates `hue` towards `towards` by half the distance, at most 15°: Material's harmonize, on hues only. */
function harmonize(hue: number, towards: number) {
  const diff = 180 - Math.abs(Math.abs(hue - towards) - 180);
  const rotate = Math.min(diff * 0.5, 15);
  return sanitize(hue + rotate * (sanitize(towards - hue) <= 180 ? 1 : -1));
}

const tones = (hue: number, chroma: number): ToneFn => {
  const p = TonalPalette.fromHueAndChroma(hue, chroma);
  return (t) => hexFromArgb(p.tone(t));
};

function seedOf(brandColor: string) {
  const hct = Hct.fromInt(argbFromHex(HEX.test(brandColor) ? brandColor : DEFAULT_BRAND));
  return { hue: hct.hue, chroma: hct.chroma, grey: hct.chroma < GREY };
}

/**
 * The brand's primary tones for emails: the page's chroma guards (a grey brand stays grey, a muted one fairly muted,
 * light tones capped) plus a cap of 64 on deep tones, so dark text on a tint never glows. `cap` calms it further.
 */
export function emailPrimary(brandColor: string, cap = Infinity): ToneFn {
  const s = seedOf(brandColor);
  const budget = Math.min(cap, s.grey ? Math.min(s.chroma, 6) : s.chroma >= 40 ? 200 : Math.max(s.chroma * 1.6, 36));
  return (t) => tones(s.hue, t >= 90 ? Math.min(budget, 36) : t >= 80 ? Math.min(budget, 48) : t <= 35 ? Math.min(budget, 64) : budget)(t);
}

/** A near-grey of the brand's hue: chroma 6 for surfaces, 10 for secondary text and lines. */
export function emailNeutral(brandColor: string, chroma: number): ToneFn {
  const s = seedOf(brandColor);
  return tones(s.hue, s.grey ? Math.min(chroma, 2) : chroma);
}

/** A status swatch's tones, harmonized with the brand, or the brand's own. */
export function emailSwatch(id: Swatch | "brand", brandColor: string): ToneFn {
  if (id === "brand") return emailPrimary(brandColor);
  const s = seedOf(brandColor);
  const [h, c] = SWATCH[id] ?? SWATCH.gray;
  const hue = id === "gray" ? s.hue : s.grey ? h : harmonize(h, s.hue);
  return tones(hue, id === "gray" ? (s.grey ? 3 : 6) : c);
}

export const EMAIL_ROLES = ["canvas", "card", "ink", "sub", "line", "pri", "onpri", "tint", "tink", "fill", "fink", "fsub", "strong"] as const;
export type EmailRole = (typeof EMAIL_ROLES)[number];
export type EmailTokens = Record<EmailRole, string>;

/**
 * An email's colours, light and dark, from the board colour and the email's accent (a status swatch or the brand):
 * canvas, card, text, lines, the button, and the accent's tint, fill and strong tones. The values prototype 37
 * computes; the email builder inlines them as hex.
 */
export function emailTokens(brandColor: string, accent: Swatch | "brand") {
  const P = emailPrimary(brandColor);
  const N = emailNeutral(brandColor, 6);
  const V = emailNeutral(brandColor, 10);
  const A = emailSwatch(accent, brandColor);
  // Dark surfaces get a calmer brand: full-chroma tones 30–50 glow on a dark screen.
  const Ad = accent === "brand" ? emailPrimary(brandColor, 56) : A;
  const light: EmailTokens = {
    canvas: N(95), card: "#ffffff", ink: N(10), sub: V(32), line: V(88), pri: P(40), onpri: "#ffffff",
    tint: A(95), tink: A(10), fill: A(90), fink: A(10), fsub: A(30), strong: A(40),
  };
  const dark: EmailTokens = {
    canvas: N(6), card: N(12), ink: N(92), sub: V(78), line: V(26), pri: P(80), onpri: P(20),
    tint: Ad(20), tink: Ad(90), fill: Ad(30), fink: Ad(92), fsub: Ad(82), strong: Ad(80),
  };
  return { light, dark, accent: { light: A, dark: Ad } };
}
