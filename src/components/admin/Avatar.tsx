import type { CSSProperties, ReactNode } from "react";
import type { Tone } from "@/lib/view";
import s from "./Avatar.module.css";

const TONES: Tone[] = ["violet", "blue", "cyan", "green", "amber", "orange", "pink"];

const FONT = { 24: 10, 28: 11, 32: 13, 40: 14 } as const;

/** The same person always gets the same palette. */
export function toneOf(name: string): Tone {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) | 0;
  return TONES[Math.abs(h) % TONES.length];
}

export function initials(name: string) {
  const words = name.replace(/\./g, "").trim().split(/\s+/).filter(Boolean);
  return (words.length ? words.map((w) => w[0]).join("") : "?").slice(0, 2).toUpperCase();
}

/**
 * Initials on a tonal circle (the image instead, if there is one). Decorative: say the name in text next to it.
 *
 *   <Avatar name="Robin Hale" />            // 28px, the list size
 *   <Avatar name={user.name} size={40} />   // menu header
 *   <AvatarStack>{voters.map((v) => <Avatar key={v.id} name={v.name} size={24} />)}</AvatarStack>
 */
export function Avatar({ name, image, size = 28, className }: { name: string; image?: string | null; size?: 24 | 28 | 32 | 40; className?: string }) {
  const style = { "--av": `${size}px`, "--avf": `${FONT[size]}px` } as CSSProperties;
  const cls = className ? `${s.av} ${className}` : s.av;
  if (image)
    // eslint-disable-next-line @next/next/no-img-element -- a tiny remote avatar; next/image needs every host configured
    return <img className={cls} style={style} src={image} alt="" width={size} height={size} />;
  return (
    <span className={cls} style={style} data-tone={toneOf(name)} aria-hidden="true">
      {initials(name)}
    </span>
  );
}

/** Overlapping avatars; set `--ring` to the surface colour they sit on if it isn't a card. */
export function AvatarStack({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={className ? `${s.stack} ${className}` : s.stack}>{children}</span>;
}
