import { describe, expect, it } from "vitest";
import { argbFromHex, Hct } from "@material/material-color-utilities";
import { brandCss, brandTokens, type Tokens } from "./palette";

// The tokens prototype 29 ships for Harbor's seed #5a3cf0 (prototypes/29-material-refined.html, ":root" blocks).
const P29: { light: Tokens; dark: Tokens } = {
  light: {
    surface: "#fcf8ff", "s-lowest": "#ffffff", "s-low": "#f6f1ff", "s-c": "#f1ecfb", "s-high": "#ebe6f5",
    "s-highest": "#e5e0ef", "on-s": "#1c1a25", "on-s-v": "#474553", outline: "#787585", "outline-v": "#c9c4d6",
    pri: "#572fff", "on-pri": "#ffffff", "pri-c": "#e4dfff", "on-pri-c": "#3f00dc", "sec-c": "#e2d4fb",
    "on-sec-c": "#3a2d4c", "ter-c": "#f9d8ff", "on-ter-c": "#5b3a66", "inv-s": "#312f3a", "inv-on-s": "#f3eefd",
    "inv-pri": "#c7bfff", err: "#ba1a1a", "err-c": "#ffdad6", "on-err-c": "#93000a",
  },
  dark: {
    surface: "#13121c", "s-lowest": "#0e0d17", "s-low": "#1c1a25", "s-c": "#201e29", "s-high": "#2a2933",
    "s-highest": "#35333f", "on-s": "#e5e0ef", "on-s-v": "#c9c4d6", outline: "#928f9f", "outline-v": "#474553",
    pri: "#c7bfff", "on-pri": "#2a009f", "pri-c": "#3f00dc", "on-pri-c": "#e4dfff", "sec-c": "#4f4161",
    "on-sec-c": "#eddcff", "ter-c": "#5b3a66", "on-ter-c": "#f9d8ff", "inv-s": "#e5e0ef", "inv-on-s": "#312f3a",
    "inv-pri": "#572fff", err: "#ffb4ab", "err-c": "#93000a", "on-err-c": "#ffdad6",
  },
};

/** Distance in HCT: tone and chroma differences plus hue difference weighted by chroma (hue means little when grey). */
function distance(a: string, b: string) {
  const x = Hct.fromInt(argbFromHex(a));
  const y = Hct.fromInt(argbFromHex(b));
  const dh = Math.abs(((x.hue - y.hue + 540) % 360) - 180);
  return Math.abs(x.tone - y.tone) + Math.abs(x.chroma - y.chroma) / 2 + (dh * Math.min(x.chroma, y.chroma)) / 360;
}

describe("brandTokens", () => {
  const generated = brandTokens("#5a3cf0");

  for (const mode of ["light", "dark"] as const) {
    it(`matches prototype 29's ${mode} tokens for #5a3cf0`, () => {
      for (const [token, expected] of Object.entries(P29[mode])) {
        const got = generated[mode][token as keyof Tokens];
        expect(distance(got, expected), `--${token}: ${got} vs ${expected}`).toBeLessThan(1.5);
      }
    });
  }

  it("falls back to the default seed for invalid colours", () => {
    expect(brandTokens("not a colour")).toEqual(generated);
  });

  it("follows the brand colour", () => {
    const green = brandTokens("#1b8a3a");
    expect(green.light.pri).not.toBe(generated.light.pri);
    expect(Hct.fromInt(argbFromHex(green.light.pri)).hue).toBeGreaterThan(100);
  });
});

describe("brandCss", () => {
  it("writes light tokens on :root and dark ones on the dark theme", () => {
    const css = brandCss("#5a3cf0");
    expect(css).toMatch(/^:root\{--surface:#fcf8ff;/);
    expect(css).toContain(':root[data-theme="dark"]{--surface:#13121c;');
  });
});

describe("brand colours that need a guard", () => {
  const chroma = (hex: string) => Hct.fromInt(argbFromHex(hex)).chroma;

  for (const seed of ["#00bcd4", "#14b8a6", "#22c55e", "#06d6a0"]) {
    it(`keeps ${seed}'s light containers calm`, () => {
      const { light, dark } = brandTokens(seed);
      expect(chroma(light["pri-c"])).toBeLessThanOrEqual(37);
      expect(chroma(light["inv-pri"])).toBeLessThanOrEqual(49);
      expect(chroma(dark.pri)).toBeLessThanOrEqual(49);
      expect(chroma(dark["on-pri-c"])).toBeLessThanOrEqual(37);
    });
  }

  it("keeps a grey or black brand grey", () => {
    for (const seed of ["#000000", "#333333"]) {
      const { light, dark } = brandTokens(seed);
      for (const hex of [light.pri, dark.pri, light["pri-c"]]) expect(chroma(hex)).toBeLessThan(16);
    }
  });

  it("keeps a muted brand muted", () => {
    const { light, dark } = brandTokens("#6b7280"); // Tailwind's gray-500, chroma about 13
    for (const hex of [light.pri, dark.pri, light["pri-c"], light["on-pri-c"]]) expect(chroma(hex)).toBeLessThanOrEqual(37);
  });
});

