import type { CSSProperties, ReactNode } from "react";
import type { ShapeName } from "@/lib/shapes";
import type { Tone } from "@/lib/view";
import { Deco, EmptyArt } from "../ui/Shapes";
import s from "./States.module.css";

/**
 * A screen with nothing in it yet (30's inbox zero, 32's "Start your roadmap"): a tonal block with cropped shapes in
 * two corners, art, a heading, a line and actions. The shapes morph while it's hovered.
 *
 *   <EmptyState tone="green" title="Inbox zero" actions={<Link className={buttonClass("strong")} href="/admin/roadmap">Open the roadmap</Link>}>
 *     Every request has an answer. <b>173</b> people heard back this month.
 *   </EmptyState>
 *
 * `art` replaces the default arch-and-cookie art (pass `null` for none); `size="lg"` is 30's bigger heading.
 */
export function EmptyState({
  title,
  children,
  actions,
  art,
  tone = "violet",
  size = "md",
  headingLevel = 2,
  shapes = ["cookie9", "flower"],
  className,
}: {
  title: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  art?: ReactNode;
  tone?: Tone;
  size?: "md" | "lg";
  headingLevel?: 1 | 2 | 3;
  /** The corner shapes: [from, to] they morph between. */
  shapes?: [ShapeName, ShapeName];
  className?: string;
}) {
  const H = `h${headingLevel}` as const;
  return (
    <section className={[s.zero, size === "lg" && s.lg, className].filter(Boolean).join(" ")} data-tone={tone} data-morph="">
      <Deco shape={shapes} className={`${s.deco} ${s.decoL}`} />
      <Deco shape={[shapes[1], shapes[0]]} className={`${s.deco} ${s.decoR}`} />
      {art === undefined ? <EmptyArt className={s.art} /> : art}
      <H>{title}</H>
      {children && <p>{children}</p>}
      {actions && <div className={s.acts}>{actions}</div>}
    </section>
  );
}

/**
 * An empty list inside a block (a status with no items, no areas yet): a dashed box with one short line.
 *
 *   <InlineEmpty>Nothing here yet. Drag an item in, or add one below.</InlineEmpty>
 */
export function InlineEmpty({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={className ? `${s.inline} ${className}` : s.inline}>{children}</p>;
}

/**
 * A loading placeholder: a block in the surrounding content colour with a shimmer. Size it with props or a class;
 * inside a tonal block it takes the block's colours. Mark the region that's loading with
 * `aria-busy="true" aria-label="Loading the roadmap"`; skeletons themselves are hidden from screen readers.
 *
 *   <div aria-busy="true" aria-label="Loading requests">
 *     <Skeleton width={200} height={22} />
 *     <Skeleton height={64} radius={6} />
 *   </div>
 */
export function Skeleton({
  width,
  height,
  radius,
  className,
  style,
}: {
  width?: number | string;
  height?: number | string;
  radius?: number | string;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <div
      aria-hidden="true"
      className={className ? `${s.sk} ${className}` : s.sk}
      style={{ width, height, borderRadius: radius, ...style }}
    />
  );
}
