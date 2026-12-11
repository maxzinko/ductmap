import { Icon, type IconName } from "@/components/ui/Icon";
import { ShapeIcon } from "@/components/ui/Shapes";
import type { ShapeName } from "@/lib/shapes";
import type { Tone } from "@/lib/view";
import s from "./Auth.module.css";

/** A bold M3 shape with an icon on it, in one of the tonal palettes. It morphs while hovered. */
export function ShapeBadge({ shape, icon, tone, className }: { shape: [ShapeName, ShapeName]; icon: IconName; tone: Tone; className?: string }) {
  return (
    <span className={`${s.shp} ${className ?? ""}`} data-tone={tone} data-morph="" aria-hidden="true">
      <ShapeIcon shape={shape} />
      <Icon name={icon} fill />
    </span>
  );
}
