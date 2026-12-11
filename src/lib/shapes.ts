/**
 * The M3 Expressive shape library, drawn as SVG paths (ported from prototype 29).
 *
 * Polar shapes sampled at the same number of points, so any two morph smoothly into each other with CSS `d`.
 * r(θ) = R·(rin + (1−rin)·f(u)), u = (1+cos nθ)/2. 'sin': scallops (cookies), 'fat': round lobes with soft notches
 * (clovers, flower), 'thin': soft points (sunny, bursts).
 */

const SHAPES = {
  circle: { n: 1, rin: 1, m: "sin", q: 1 },
  cookie4: { n: 4, rin: 0.86, m: "fat", q: 1.5 },
  cookie7: { n: 7, rin: 0.86, m: "sin", q: 1 },
  cookie9: { n: 9, rin: 0.87, m: "sin", q: 1 },
  cookie12: { n: 12, rin: 0.89, m: "sin", q: 1 },
  clover4: { n: 4, rin: 0.68, m: "fat", q: 2.4 },
  clover8: { n: 8, rin: 0.7, m: "fat", q: 2.4 },
  flower: { n: 8, rin: 0.76, m: "fat", q: 1.7 },
  sunny: { n: 8, rin: 0.84, m: "thin", q: 1.5 },
  verysunny: { n: 8, rin: 0.7, m: "thin", q: 2.2 },
  softburst: { n: 10, rin: 0.8, m: "thin", q: 1.7 },
  burst12: { n: 12, rin: 0.76, m: "thin", q: 2.4 },
} as const;

export type ShapeName = keyof typeof SHAPES;

const cache = new Map<string, string>();

export function shapePath(name: ShapeName, cx = 50, cy = 50, R = 50, rot = 0): string {
  const key = `${name}${cx},${cy},${R},${rot}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const s = SHAPES[name];
  const N = 144;
  const r0 = (rot * Math.PI) / 180;
  let d = "";
  for (let k = 0; k < N; k++) {
    const th = (k / N) * Math.PI * 2;
    const u = (1 + Math.cos(s.n * th)) / 2;
    const f = s.m === "fat" ? 1 - Math.pow(1 - u, s.q) : s.m === "thin" ? Math.pow(u, s.q) : u;
    const r = R * (s.rin + (1 - s.rin) * f);
    const a = th + r0 - Math.PI / 2;
    d += `${k ? "L" : "M"}${(cx + r * Math.cos(a)).toFixed(1)} ${(cy + r * Math.sin(a)).toFixed(1)}`;
  }
  d += "Z";
  cache.set(key, d);
  return d;
}

/** One shape per status kind, and what it morphs into on hover. */
export const KIND_SHAPE: Record<"backlog" | "planned" | "progress" | "done", [ShapeName, ShapeName]> = {
  backlog: ["flower", "clover8"],
  planned: ["clover4", "cookie4"],
  progress: ["sunny", "verysunny"],
  done: ["cookie12", "burst12"],
};

/** Request statuses get shapes too (request detail hero). */
export const REQUEST_SHAPE: Record<"open" | "review" | "accepted" | "declined", [ShapeName, ShapeName]> = {
  open: ["flower", "clover8"],
  review: ["sunny", "verysunny"],
  accepted: ["cookie12", "burst12"],
  declined: ["cookie4", "clover4"],
};
