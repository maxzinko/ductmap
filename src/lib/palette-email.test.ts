import { describe, expect, it } from "vitest";
import { argbFromHex, Hct } from "@material/material-color-utilities";
import { emailTokens, type EmailTokens } from "./palette";

// What prototype 37 computes (its `.em` custom properties) for a few emails and board colours.
const P37: Record<string, { brand: string; accent: Parameters<typeof emailTokens>[1]; dark: boolean; t: EmailTokens }> = {
  "shipped, violet, light": {
    brand: "#5a3cf0",
    accent: "green",
    dark: false,
    t: {
      canvas: "#f4eff7",
      card: "#ffffff",
      ink: "#1c1b20",
      sub: "#4c4a56",
      line: "#dfdbe9",
      pri: "#572fff",
      onpri: "#ffffff",
      tint: "#c0ffd5",
      tink: "#002111",
      fill: "#a5f4c2",
      fink: "#002111",
      fsub: "#005230",
      strong: "#1a6b45",
    },
  },
  "shipped, violet, dark": {
    brand: "#5a3cf0",
    accent: "green",
    dark: true,
    t: {
      canvas: "#141318",
      card: "#201f25",
      ink: "#ebe6ef",
      sub: "#c3bfcd",
      line: "#3e3c48",
      pri: "#c7bfff",
      onpri: "#2b059b",
      tint: "#003920",
      tink: "#a5f4c2",
      fill: "#005230",
      fink: "#aaf9c7",
      fsub: "#8fddad",
      strong: "#89d7a7",
    },
  },
  "confirm, violet, light": {
    brand: "#5a3cf0",
    accent: "brand",
    dark: false,
    t: {
      canvas: "#f4eff7",
      card: "#ffffff",
      ink: "#1c1b20",
      sub: "#4c4a56",
      line: "#dfdbe9",
      pri: "#572fff",
      onpri: "#ffffff",
      tint: "#f3eeff",
      tink: "#180065",
      fill: "#e4dfff",
      fink: "#180065",
      fsub: "#422db1",
      strong: "#572fff",
    },
  },
  "confirm, violet, dark": {
    brand: "#5a3cf0",
    accent: "brand",
    dark: true,
    t: {
      canvas: "#141318",
      card: "#201f25",
      ink: "#ebe6ef",
      sub: "#c3bfcd",
      line: "#3e3c48",
      pri: "#c7bfff",
      onpri: "#2b059b",
      tint: "#2c1987",
      tink: "#e4dfff",
      fill: "#44359e",
      fink: "#eae5ff",
      fsub: "#cdc5ff",
      strong: "#c7bfff",
    },
  },
  "review, teal, light": {
    brand: "#0d9488",
    accent: "amber",
    dark: false,
    t: {
      canvas: "#ecf2f0",
      card: "#ffffff",
      ink: "#161d1c",
      sub: "#414e4c",
      line: "#d1e0dc",
      pri: "#006a61",
      onpri: "#ffffff",
      tint: "#fff1b6",
      tink: "#211b00",
      fill: "#fbe366",
      fink: "#211b00",
      fsub: "#524700",
      strong: "#6d5e00",
    },
  },
  "confirm, black, dark": {
    brand: "#18181b",
    accent: "brand",
    dark: true,
    t: {
      canvas: "#131315",
      card: "#201f21",
      ink: "#ebe7e9",
      sub: "#c3c0c2",
      line: "#3e3d3f",
      pri: "#c8c5ca",
      onpri: "#303033",
      tint: "#303033",
      tink: "#e4e1e6",
      fill: "#47464a",
      fink: "#eae7eb",
      fsub: "#cecbcf",
      strong: "#c8c5ca",
    },
  },
};

/** Distance in HCT (37 solves gamut a little differently from Material's library, so allow a hair). */
function distance(a: string, b: string) {
  const x = Hct.fromInt(argbFromHex(a));
  const y = Hct.fromInt(argbFromHex(b));
  const dh = Math.abs(((x.hue - y.hue + 540) % 360) - 180);
  return Math.abs(x.tone - y.tone) + Math.abs(x.chroma - y.chroma) / 2 + (dh * Math.min(x.chroma, y.chroma)) / 360;
}

describe("emailTokens", () => {
  for (const [name, c] of Object.entries(P37)) {
    it(`matches prototype 37: ${name}`, () => {
      const got = emailTokens(c.brand, c.accent)[c.dark ? "dark" : "light"];
      for (const [role, want] of Object.entries(c.t))
        expect(distance(got[role as keyof EmailTokens], want), `${role}: ${got[role as keyof EmailTokens]} vs ${want}`).toBeLessThan(1.5);
    });
  }

  it("falls back to the default violet for a bad colour", () => {
    expect(emailTokens("nope", "brand").light.pri).toBe(emailTokens("#5a3cf0", "brand").light.pri);
  });
});
