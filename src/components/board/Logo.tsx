import type { Tone } from "@/lib/view";
import styles from "./Logo.module.css";

/**
 * The board's mark. Its own logo when the owner uploaded one; otherwise four quarter leaves in the status colours,
 * making one clover.
 */
export function Logo({ tones, logoUrl, small, className }: { tones: Tone[]; logoUrl?: string | null; small?: boolean; className?: string }) {
  const extra = `${small ? styles.small : ""} ${className ?? ""}`;
  if (logoUrl) {
    // Logos live on the owner's storage (any S3-compatible host), so next/image's allow-list doesn't fit here.
    // eslint-disable-next-line @next/next/no-img-element
    return <img className={`${styles.img} ${extra}`} src={logoUrl} alt="" />;
  }
  return (
    <span className={`${styles.logo} ${extra}`} aria-hidden="true">
      {[0, 1, 2, 3].map((k) => (
        <i key={k} data-tone={tones[k] ?? "gray"} />
      ))}
    </span>
  );
}
