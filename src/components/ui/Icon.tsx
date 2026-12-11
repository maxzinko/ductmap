import { ICON_PATHS, type IconName } from "./icon-paths";
import styles from "./Icon.module.css";

export type { IconName };

/**
 * A Material Symbols Rounded icon as inline SVG (1em square, currentColor).
 * `fill`: false outlined, true filled, "auto" both, crossfading on the inherited `--icon-fill` (0 or 1), like the
 * FILL axis of the icon font: a parent sets `--icon-fill: 1` when it's selected or pressed.
 */
export function Icon({ name, fill = false, size, className }: { name: IconName; fill?: boolean | "auto"; size?: number; className?: string }) {
  const [outlined, filled] = ICON_PATHS[name];
  return (
    <svg
      className={className ? `${styles.icon} ${className}` : styles.icon}
      viewBox="0 -960 960 960"
      aria-hidden="true"
      focusable="false"
      style={size ? { fontSize: size } : undefined}
    >
      {fill === "auto" ? (
        <>
          <path className={styles.o} d={outlined} />
          <path className={styles.f} d={filled} />
        </>
      ) : (
        <path d={fill ? filled : outlined} />
      )}
    </svg>
  );
}
