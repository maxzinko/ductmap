// Ductmap's background patterns: seamless SVG tiles (brand/patterns/*.svg) and large PNG wallpapers.
//
//   node brand/tools/patterns.mjs
//
// All patterns use the logo's own geometry: pills one bar (h = 12) tall on a quarter-bar grid, or the M3 status
// shapes from src/lib/shapes.ts. The tiles are deterministic (seeded), so rebuilding gives the same files.
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const ROOT = path.join(import.meta.dirname, "..");
const OUT = path.join(ROOT, "patterns");
fs.mkdirSync(OUT, { recursive: true });
const n = (x) => +x.toFixed(2);

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}
const pick = (r, list) => list[Math.floor(r() * list.length)];
function weighted(r, pairs) {
  let t = r() * pairs.reduce((a, p) => a + p[1], 0);
  for (const [v, w] of pairs) if ((t -= w) < 0) return v;
  return pairs[pairs.length - 1][0];
}
const pill = (x, y, w, h = 12) => `M${n(x + h / 2)} ${n(y)}h${n(w - h)}a${h / 2} ${h / 2} 0 0 1 0 ${h}h${n(-(w - h))}a${h / 2} ${h / 2} 0 0 1 0 ${-h}z`;

/* Roadmap: rows of bars like a busy plan. Bars are h tall, rows h/4 apart, lengths and gaps in quarters. */
function roadmap({ seed, bg, colours, rows = 16, quarters = 160 }) {
  const Q = 3, H = 12, W = quarters * Q, TH = rows * (H + Q);
  const r = rng(seed);
  let body = "";
  for (let row = 0; row < rows; row++) {
    const y = row * (H + Q) + Q / 2;
    let x = Math.floor(r() * 8) * Q; // start somewhere in the first 8 quarters
    const start = x;
    while (true) {
      const len = pick(r, [6, 8, 10, 11, 12, 14, 16]) * Q;
      const gap = pick(r, [4, 6, 8, 10, 14, 18, 24]) * Q;
      if (x + len + gap > start + W) break;
      const fill = weighted(r, colours);
      // draw it, and again one tile to the left when it runs off the right edge, so the tile repeats seamlessly
      body += `<path fill="${fill}" d="${pill(x, y, len)}${x + len > W ? pill(x - W, y, len) : ""}"/>`;
      x += len + gap;
    }
  }
  return { w: W, h: TH, svg: `<rect width="${W}" height="${TH}" fill="${bg}"/>${body}` };
}

/* Shapes: the four status shapes on a grid, turned a little each time. */
const SHAPES = {
  flower: { n: 8, rin: 0.76, m: "fat", q: 1.7 },
  clover4: { n: 4, rin: 0.68, m: "fat", q: 2.4 },
  sunny: { n: 8, rin: 0.84, m: "thin", q: 1.5 },
  cookie12: { n: 12, rin: 0.89, m: "sin", q: 1 },
};
function shapeD(name, cx, cy, R, rot) {
  const s = SHAPES[name];
  let d = "";
  for (let k = 0; k < 96; k++) {
    const th = (k / 96) * Math.PI * 2, u = (1 + Math.cos(s.n * th)) / 2;
    const f = s.m === "fat" ? 1 - Math.pow(1 - u, s.q) : s.m === "thin" ? Math.pow(u, s.q) : u;
    const rr = R * (s.rin + (1 - s.rin) * f), a = th + (rot * Math.PI) / 180 - Math.PI / 2;
    d += `${k ? "L" : "M"}${n(cx + rr * Math.cos(a))} ${n(cy + rr * Math.sin(a))}`;
  }
  return d + "Z";
}
function shapes({ seed, bg, colours, cell = 72, count = 4 }) {
  const r = rng(seed), W = cell * count;
  const order = ["flower", "clover4", "sunny", "cookie12"];
  let body = "";
  for (let j = 0; j < count; j++)
    for (let i = 0; i < count; i++) {
      const name = order[(i + j * 3) % 4];
      const big = r() < 0.5;
      body += `<path fill="${weighted(r, colours)}" d="${shapeD(name, i * cell + cell / 2, j * cell + cell / 2, big ? cell * 0.36 : cell * 0.24, Math.floor(r() * 8) * 15)}"/>`;
    }
  return { w: W, h: W, svg: `<rect width="${W}" height="${W}" fill="${bg}"/>${body}` };
}

/* Marks: the logo repeated in a half-drop grid, one colour. */
function marks({ bg, fill, cell = 84 }) {
  const W = cell * 2, Hh = cell * 2;
  const m = (dx, dy) => `${pill(dx, dy, 30)}${pill(dx + 9, dy + 15, 33)}${pill(dx, dy + 30, 24)}`;
  const o = (cell - 42) / 2;
  let d = m(o, o) + m(cell + o, o + cell / 2) + m(o, cell + o) + m(cell + o, o - cell / 2) + m(cell + o, o + cell * 1.5);
  return { w: W, h: Hh, svg: `<rect width="${W}" height="${Hh}" fill="${bg}"/><path fill="${fill}" d="${d}"/>` };
}

const SETS = [
  ["roadmap-light", roadmap({ seed: 7, bg: "#f1ecfb", colours: [["#d6cfff", 5], ["#e4dfff", 4], ["#5a3cf0", 1.4], ["#f2a33a", 0.7], ["#2e9b5a", 0.7]] })],
  ["roadmap-violet", roadmap({ seed: 11, bg: "#5a3cf0", colours: [["#6549fb", 5], ["#725cff", 3], ["#4c27e2", 3], ["#ffb963", 0.3], ["#73dc93", 0.3]] })],
  ["roadmap-dark", roadmap({ seed: 5, bg: "#13121c", colours: [["#201e29", 6], ["#2a2933", 4], ["#aca0fb", 0.5], ["#f3bf48", 0.3], ["#82b97a", 0.3]] })],
  ["shapes-light", shapes({ seed: 3, bg: "#f1ecfb", colours: [["#e4dfff", 4], ["#c7bfff", 3], ["#5a3cf0", 1.2], ["#f2a33a", 0.8], ["#2e9b5a", 0.8]] })],
  ["shapes-violet", shapes({ seed: 9, bg: "#5a3cf0", colours: [["#6549fb", 5], ["#725cff", 3], ["#4c27e2", 3]] })],
  ["marks-violet", marks({ bg: "#5a3cf0", fill: "#6a4ffc" })],
  ["marks-light", marks({ bg: "#f1ecfb", fill: "#e2dbfb" })],
];

(async () => {
  for (const [name, t] of SETS) {
    const tile = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${t.w} ${t.h}" width="${t.w}" height="${t.h}">${t.svg}</svg>\n`;
    fs.writeFileSync(path.join(OUT, `${name}.svg`), tile);
    // a 2400×1350 wallpaper (slides, video, desktop), the tile at 2× scale
    const W = 2400, H = 1350, s = 2;
    const wall = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}"><defs><pattern id="p" width="${t.w * s}" height="${t.h * s}" patternUnits="userSpaceOnUse"><g transform="scale(${s})">${t.svg}</g></pattern></defs><rect width="${W}" height="${H}" fill="url(#p)"/></svg>`;
    await sharp(Buffer.from(wall)).png({ compressionLevel: 9 }).toFile(path.join(OUT, `${name}-2400.png`));
    console.log(`patterns/${name}.svg ${t.w}x${t.h}  ${tile.length} B, ${name}-2400.png`);
  }
})();
