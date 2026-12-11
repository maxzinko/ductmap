import type { CSSProperties } from "react";
import { shapePath, type ShapeName } from "@/lib/shapes";
import styles from "./Shapes.module.css";

/** A path that morphs into `to` (and turns) when an ancestor marked `data-morph` is hovered. */
function MorphPath({ from, to, cx = 50, cy = 50, r = 50, rot = 0, className }: { from: ShapeName; to?: ShapeName; cx?: number; cy?: number; r?: number; rot?: number; className?: string }) {
  return (
    <path
      className={[to && styles.mm, className].filter(Boolean).join(" ") || undefined}
      d={shapePath(from, cx, cy, r, rot)}
      style={to ? ({ "--d2": `path('${shapePath(to, cx, cy, r, rot)}')` } as CSSProperties) : undefined}
    />
  );
}

/** A big decorative M3 shape, cropped by the edge of the block it sits in. Position it with `className`. */
export function Deco({ shape, className }: { shape: [ShapeName, ShapeName]; className?: string }) {
  return (
    <svg className={`${styles.deco} ${className ?? ""}`} viewBox="0 0 100 100" aria-hidden="true">
      <MorphPath from={shape[0]} to={shape[1]} />
    </svg>
  );
}

/** A filled shape used as an icon background (submit choices). */
export function ShapeIcon({ shape, className }: { shape: [ShapeName, ShapeName]; className?: string }) {
  return (
    <svg className={`${styles.shapeIcon} ${className ?? ""}`} viewBox="0 0 100 100" aria-hidden="true">
      <MorphPath from={shape[0]} to={shape[1]} />
    </svg>
  );
}

/* Shape art: compositions of M3 shapes for release heroes and the requests hero.
   Tones: a = strong, b = shape, c = strong stroke, d = card, e = mid. .mm paths morph on hover; m1/m2/m3 drift. */
const s = styles;
const P = (name: ShapeName, cx: number, cy: number, r: number, cls: string, rot = 0, to?: ShapeName) => (
  <MorphPath from={name} to={to} cx={cx} cy={cy} r={r} rot={rot} className={s[cls]} />
);
const ART = [
  () => (
    <>
      <g className={s.m1}>{P("cookie12", 236, 104, 84, "b", 0, "burst12")}</g>
      <g className={s.m2}>
        <path className={s.a} d="M92 210V150a46 46 0 0 1 92 0v60z" />
      </g>
      <g className={s.m3}>{P("sunny", 300, 40, 26, "a", 0, "verysunny")}</g>
      <rect className={s.d} x="196" y="150" width="104" height="34" rx="17" transform="rotate(-14 248 167)" />
      <circle className={s.e} cx="138" cy="60" r="16" />
    </>
  ),
  () => (
    <>
      <g className={s.m1}>{P("softburst", 222, 108, 86, "b", 0, "sunny")}</g>
      <g className={s.m2}>
        <path className={s.a} d="M100 196a64 64 0 0 1 128 0z" />
      </g>
      <g className={s.m3}>
        <circle className={s.c} cx="300" cy="52" r="22" />
      </g>
      {[0, 1, 2].flatMap((x) => [0, 1, 2].map((y) => <circle key={`${x}${y}`} className={s.a} cx={96 + x * 18} cy={36 + y * 18} r="5" />))}
      <circle className={s.d} cx="222" cy="108" r="26" />
    </>
  ),
  () => (
    <>
      <g className={s.m1}>
        <path className={s.b} d="M160 206V112a56 56 0 0 1 112 0v94z" />
      </g>
      <g className={s.m2}>{P("flower", 128, 66, 36, "a", 0, "clover8")}</g>
      <g className={s.m3}>
        <rect className={s.e} x="262" y="36" width="44" height="96" rx="22" transform="rotate(18 284 84)" />
      </g>
      <circle className={s.d} cx="216" cy="120" r="22" />
      {P("cookie7", 300, 178, 22, "a")}
    </>
  ),
  () => (
    <>
      <g className={s.m1}>{P("clover4", 238, 116, 84, "a", 45, "cookie4")}</g>
      <g className={s.m2}>
        <circle className={s.b} cx="122" cy="74" r="42" />
      </g>
      <g className={s.m3}>{P("cookie9", 316, 34, 22, "e", 0, "flower")}</g>
      <rect className={s.d} x="80" y="160" width="110" height="34" rx="17" />
      <circle className={s.d} cx="238" cy="116" r="20" />
    </>
  ),
  () => (
    <>
      <g className={s.m1}>
        <rect className={s.b} x="110" y="96" width="46" height="104" rx="23" />
      </g>
      <g className={s.m2}>
        <rect className={s.a} x="168" y="52" width="46" height="148" rx="23" />
      </g>
      <g className={s.m3}>
        <rect className={s.e} x="226" y="122" width="46" height="78" rx="23" />
      </g>
      {P("sunny", 270, 62, 34, "a", 0, "verysunny")}
      <circle className={s.d} cx="134" cy="56" r="20" />
    </>
  ),
  () => (
    <>
      <g className={s.m1}>{P("verysunny", 222, 110, 82, "b", 0, "sunny")}</g>
      <g className={s.m2}>{P("cookie12", 222, 110, 40, "a", 0, "burst12")}</g>
      <g className={s.m3}>
        <rect className={s.d} x="86" y="152" width="96" height="36" rx="18" transform="rotate(-18 134 170)" />
      </g>
      <circle className={s.e} cx="312" cy="38" r="15" />
    </>
  ),
];

/** `slice` fills a box of any shape, cropping the art (thumbnails). */
export function ShapeArt({ variant, className, slice }: { variant: number; className?: string; slice?: boolean }) {
  const Art = ART[variant % ART.length];
  return (
    <svg className={`${styles.art} ${className ?? ""}`} viewBox="60 0 270 220" preserveAspectRatio={slice ? "xMidYMid slice" : undefined} aria-hidden="true">
      <Art />
    </svg>
  );
}

/** Empty-state art: an arch, a cookie and a pill. */
export function EmptyArt({ className }: { className?: string }) {
  return (
    <svg className={`${styles.empty} ${className ?? ""}`} viewBox="0 0 132 96" aria-hidden="true">
      <path className={s.b} d="M8 92V52a26 26 0 0 1 52 0v40z" />
      <path className={s.a} d={shapePath("cookie9", 88, 40, 30, 10)} />
      <rect className={s.d} x="72" y="70" width="52" height="20" rx="10" />
      <circle className={s.a} cx="34" cy="56" r="9" />
    </svg>
  );
}
