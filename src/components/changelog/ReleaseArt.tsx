import type { CSSProperties, ReactNode } from "react";
import { shapePath, type ShapeName } from "@/lib/shapes";
import type { PostArtView } from "@/lib/view";
import { ShapeArt } from "../ui/Shapes";
import shapes from "../ui/Shapes.module.css";

/**
 * A release's hero art (prototypes 29 and 33). Seeds 0–5 are 29's six compositions, exactly, so older posts look as
 * they always did. Any other seed is generated from the same shapes and tones (a = strong, b = shape, c = strong ring,
 * d = card, e = mid), big and cropped by the card edge; the composer's Shuffle picks a new seed. Paths marked to
 * morph do so while the card is hovered.
 */
export function ReleaseArt({ art, className, slice }: { art: PostArtView; className?: string; slice?: boolean }) {
  if (art.kind === "none") return null;
  if (art.kind === "image") {
    // Uploaded art lives in the board's own storage (S3 in the cloud), so next/image's allow-list doesn't fit.
    // eslint-disable-next-line @next/next/no-img-element
    return <img className={className} src={art.url} alt="" />;
  }
  if (art.seed < 6) return <ShapeArt variant={art.seed} className={className} slice={slice} />;
  return (
    <svg
      className={`${shapes.art} ${className ?? ""}`}
      viewBox="60 0 270 220"
      preserveAspectRatio={slice ? "xMidYMid slice" : undefined}
      aria-hidden="true"
    >
      {generated(art.seed)}
    </svg>
  );
}

/** mulberry32: a small seeded random generator, the same one prototype 33 uses, so a seed always draws the same art. */
function rng(seed: number) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const BIGS: [ShapeName, ShapeName][] = [
  ["cookie12", "burst12"],
  ["softburst", "sunny"],
  ["verysunny", "sunny"],
  ["clover4", "cookie4"],
  ["flower", "clover8"],
  ["cookie9", "flower"],
  ["clover8", "flower"],
  ["burst12", "cookie12"],
  ["sunny", "verysunny"],
  ["cookie7", "cookie9"],
];
const SMALLS: [ShapeName, ShapeName][] = [
  ["sunny", "verysunny"],
  ["cookie9", "flower"],
  ["flower", "clover8"],
  ["cookie7", "cookie9"],
  ["clover4", "cookie4"],
  ["softburst", "sunny"],
];

type ToneClass = "a" | "b" | "c" | "d" | "e";

function Morph({ pair, cx, cy, r, rot = 0, tone }: { pair: [ShapeName, ShapeName]; cx: number; cy: number; r: number; rot?: number; tone: ToneClass }) {
  return (
    <path
      className={`${shapes[tone]} ${shapes.mm}`}
      d={shapePath(pair[0], cx, cy, r, rot)}
      style={{ "--d2": `path('${shapePath(pair[1], cx, cy, r, rot)}')` } as CSSProperties}
    />
  );
}

/** Prototype 33's genArt(), as React. */
function generated(seed: number): ReactNode {
  const r = rng(seed * 7919 + 13);
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
  const bt = (a: number, b: number) => Math.round(a + r() * (b - a));
  const big = pick(BIGS);
  const sm = pick(SMALLS);
  const bigTone: ToneClass = r() < 0.65 ? "b" : "a";
  const midTone: ToneClass = bigTone === "b" ? "a" : "b";
  const bx = bt(214, 244);
  const by = bt(98, 118);
  const bR = bt(78, 88);
  const rot = bt(0, 40);
  const out: ReactNode[] = [
    <g key="m1" className={shapes.m1}>
      <Morph pair={big} cx={bx} cy={by} r={bR} rot={rot} tone={bigTone} />
    </g>,
  ];
  const mid = Math.floor(r() * 4);
  const mx = bt(88, 124);
  const s = shapes;
  if (mid === 0)
    out.push(
      <g key="m2" className={s.m2}>
        <path className={s[midTone]} d={`M${mx} 214V${bt(142, 160)}a46 46 0 0 1 92 0V214z`} />
      </g>,
    );
  else if (mid === 1)
    out.push(
      <g key="m2" className={s.m2}>
        <path className={s[midTone]} d={`M${mx} ${bt(194, 202)}a64 64 0 0 1 128 0z`} />
      </g>,
    );
  else if (mid === 2) {
    const y = bt(64, 104);
    out.push(
      <g key="m2" className={s.m2}>
        <rect className={s[midTone]} x={mx} y={y} width="46" height={214 - y} rx="23" />
      </g>,
    );
  } else
    out.push(
      <g key="m2" className={s.m2}>
        <circle className={s[midTone]} cx={mx + 30} cy={bt(64, 92)} r={bt(34, 44)} />
      </g>,
    );
  const smX = bt(292, 316);
  const smY = bt(30, 50);
  const smR = bt(18, 26);
  out.push(
    <g key="m3" className={s.m3}>
      <Morph pair={sm} cx={smX} cy={smY} r={smR} tone={r() < 0.5 ? "a" : "e"} />
    </g>,
  );
  const ex = Math.floor(r() * 3);
  if (ex === 0) {
    const dx = bt(84, 100);
    const dy = bt(26, 38);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) out.push(<circle key={`dot${i}${j}`} className={s.a} cx={dx + i * 18} cy={dy + j * 18} r="5" />);
  } else if (ex === 1) out.push(<circle key="ring" className={s.c} cx={bt(150, 176)} cy={bt(36, 52)} r="18" />);
  else {
    const x = bt(188, 206);
    const y = bt(152, 166);
    out.push(<rect key="pill" className={s.d} x={x} y={y} width="104" height="34" rx="17" transform={`rotate(${bt(-18, -8)} 248 170)`} />);
  }
  if (r() < 0.6) out.push(<circle key="dot" className={s.d} cx={bx} cy={by} r={bt(18, 26)} />);
  return out;
}
