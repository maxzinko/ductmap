"use client";

import type { Ref } from "react";
import { Icon } from "@/components/ui/Icon";
import s from "./Auth.module.css";

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** M3 outlined email field with a mail icon, a floating label and a supporting line that turns into the error. */
export function EmailField({
  ref,
  id,
  label,
  value,
  onChange,
  error,
  help,
  disabled,
}: {
  ref?: Ref<HTMLInputElement>;
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  help?: string;
  disabled?: boolean;
}) {
  return (
    <>
      <label className={s.tf}>
        <Icon name="mail" />
        <input
          ref={ref}
          id={id}
          type="email"
          name="email"
          placeholder="you@yourapp.com"
          autoComplete="email"
          spellCheck={false}
          autoCapitalize="off"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          aria-describedby={`${id}Sup`}
          aria-invalid={error ? true : undefined}
        />
        <span className={s.tfL}>{label}</span>
      </label>
      <div className={`${s.sup} ${error ? s.supErr : ""}`} id={`${id}Sup`}>
        {error || help || ""}
      </div>
    </>
  );
}
