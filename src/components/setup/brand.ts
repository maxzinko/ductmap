import { argbFromHex, hexFromArgb, Hct, SchemeVibrant } from "@material/material-color-utilities";
import { brandTokens, DEFAULT_BRAND, type Tokens } from "@/lib/palette";

/**
 * The owner's colour, scoped: everything inside `[data-bs]` (the live preview, the status pane, the Done hero, the
 * palette strip) wears the M3 scheme made from it, while the setup chrome stays Ductmap's.
 */

export const HEX = /^#[0-9a-f]{6}$/i;

/** The 13 tones of the primary palette, for the strip under the colour picker. */
export const STRIP = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 95, 99, 100] as const;

function strip(seed: string) {
  const p = new SchemeVibrant(Hct.fromInt(argbFromHex(seed)), false, 0, "2021").primaryPalette;
  return STRIP.map((t) => `--p${t}:${hexFromArgb(p.tone(t))}`).join(";");
}

/** White or near-black, whichever reads better on the raw brand colour (the logo tile). */
export function onBrand(hex: string) {
  const lum = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)))
    .reduce((a, c, i) => a + c * [0.2126, 0.7152, 0.0722][i], 0);
  return 1.05 / (lum + 0.05) >= (lum + 0.05) / 0.05 ? "#ffffff" : "#111114";
}

const decl = (t: Tokens) =>
  Object.entries(t)
    .map(([k, v]) => `--${k}:${v}`)
    .join(";");

/** A stylesheet for `[data-bs]` in both themes. The derived roles are repeated so they resolve inside the scope. */
export function brandScopeCss(color: string) {
  const seed = HEX.test(color) ? color.toLowerCase() : DEFAULT_BRAND;
  const { light, dark } = brandTokens(seed);
  const raw = `--brand:${seed};--on-brand:${onBrand(seed)};${strip(seed)}`;
  return (
    `[data-bs]{${decl(light)};${raw};--bg:var(--s-low);--bar:var(--s-c);--row:var(--s-lowest);--dlg:var(--s-high);--tile:var(--s-lowest);--focus:var(--pri)}` +
    `:root[data-theme="dark"] [data-bs]{${decl(dark)};--bg:var(--surface);--bar:var(--s-c);--row:var(--s-c);--dlg:var(--s-high);--tile:var(--s-c)}`
  );
}
