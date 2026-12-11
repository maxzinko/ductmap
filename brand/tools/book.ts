/**
 * Fill brand/index.html with data it can't compute itself, so the page stays one self-contained file:
 * - the colour tokens and tonal palettes, from the app's own src/lib/palette.ts and material-color-utilities
 * - the outlined wordmark path, from logo/ductmap-lockup.svg
 *
 *   npx tsx brand/tools/book.ts
 */
import fs from "node:fs";
import path from "node:path";
import { argbFromHex, hexFromArgb, Hct, SchemeVibrant, TonalPalette } from "@material/material-color-utilities";
import { brandTokens, DEFAULT_BRAND } from "../../src/lib/palette";

const ROOT = path.join(__dirname, "..");
const TONES = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 95, 99, 100];

const tonal = (hex: string) => {
  const p = TonalPalette.fromInt(argbFromHex(hex));
  return Object.fromEntries(TONES.map((t) => [t, hexFromArgb(p.tone(t))]));
};
const scheme = new SchemeVibrant(Hct.fromInt(argbFromHex(DEFAULT_BRAND)), false, 0, "2021");
const fromPalette = (p: TonalPalette) => Object.fromEntries(TONES.map((t) => [t, hexFromArgb(p.tone(t))]));

const colours = {
  seed: DEFAULT_BRAND,
  tokens: brandTokens(DEFAULT_BRAND),
  palettes: {
    primary: fromPalette(scheme.primaryPalette),
    secondary: fromPalette(scheme.secondaryPalette),
    tertiary: fromPalette(scheme.tertiaryPalette),
    neutral: fromPalette(scheme.neutralPalette),
    orange: tonal("#f2a33a"),
    green: tonal("#2e9b5a"),
  },
};

const lockup = fs.readFileSync(path.join(ROOT, "logo/ductmap-lockup.svg"), "utf8");
const word = [...lockup.matchAll(/ d="([^"]+)"/g)].pop()![1];

const file = path.join(ROOT, "index.html");
let html = fs.readFileSync(file, "utf8");
const fill = (name: string, value: unknown) => {
  const re = new RegExp(`/\\*@${name}\\*/[\\s\\S]*?/\\*@end\\*/`);
  if (!re.test(html)) throw new Error(`no /*@${name}*/ slot in index.html`);
  html = html.replace(re, `/*@${name}*/${JSON.stringify(value)}/*@end*/`);
};
fill("colours", colours);
fill("word", word);
fill("geo", JSON.parse(fs.readFileSync(path.join(ROOT, "tools/src/geometry.json"), "utf8")));
fs.writeFileSync(file, html);
console.log(`index.html: colours and wordmark filled (${html.length} B)`);
