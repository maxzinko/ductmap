"use client";

import { Button, type ButtonSize, type ButtonVariant } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { useSuggest } from "./Submit";

/** "Suggest a feature". In the top bar it turns into a FAB on phones (see Header.module.css). */
export function SuggestButton({
  variant = "filled",
  size,
  className,
  labelClassName,
  label = "Suggest a feature",
  prefill,
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
  labelClassName?: string;
  label?: string;
  prefill?: string;
}) {
  const suggest = useSuggest();
  return (
    <Button variant={variant} size={size} className={className} onClick={() => suggest(prefill)}>
      <Icon name="add" />
      <span className={labelClassName}>{label}</span>
    </Button>
  );
}
