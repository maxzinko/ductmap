"use client";

import { useEffect, useRef, useState, type ComponentProps, type CSSProperties, type ReactNode } from "react";
import { shapePath, type ShapeName } from "@/lib/shapes";
import type { Tone } from "@/lib/view";
import { Button, iconButtonClass } from "../ui/Button";
import { Icon, type IconName } from "../ui/Icon";
import s from "./bits.module.css";

export { s as bitsStyles };

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

/* ---------- text fields ---------- */

type FieldProps = {
  id: string;
  label: string;
  icon?: IconName;
  mono?: boolean;
  /** Error under the field; replaces `sup`. */
  error?: string | null;
  /** Supporting text under the field. Pass `false` for no row at all. */
  sup?: ReactNode | false;
  className?: string;
} & Omit<ComponentProps<"input">, "id" | "className">;

/** M3 outlined text field with a floating label and a supporting line for help or an error. */
export function Field({ id, label, icon, mono, error, sup, className, ...input }: FieldProps) {
  const supId = `${id}-sup`;
  return (
    <div className={cx(s.fld, className)}>
      <label className={cx(s.tf, icon && s.icon, mono && s.mono)}>
        {icon && <Icon name={icon} />}
        <input
          id={id}
          placeholder=" "
          aria-invalid={error ? true : undefined}
          aria-describedby={sup === false && !error ? undefined : supId}
          {...input}
        />
        <span className={s.l}>{label}</span>
      </label>
      {(sup !== false || error) && (
        <div className={cx(s.sup, error && s.err)} id={supId}>
          {error || sup}
        </div>
      )}
    </div>
  );
}

/** A secret: password, API key, client secret. The eye shows it. */
export function SecretField({ id, label, error, sup, className, ...input }: Omit<FieldProps, "icon" | "mono" | "type">) {
  const [show, setShow] = useState(false);
  const supId = `${id}-sup`;
  return (
    <div className={cx(s.fld, className)}>
      <label className={cx(s.tf, s.pw, s.mono)}>
        <input
          id={id}
          type={show ? "text" : "password"}
          placeholder=" "
          autoComplete="off"
          spellCheck={false}
          autoCapitalize="off"
          aria-invalid={error ? true : undefined}
          aria-describedby={supId}
          {...input}
        />
        <span className={s.l}>{label}</span>
      </label>
      <button
        type="button"
        className={iconButtonClass(s.eye)}
        aria-pressed={show}
        aria-label={`Show ${label.toLowerCase()}`}
        onClick={() => setShow((v) => !v)}
      >
        <Icon name={show ? "visibility_off" : "visibility"} />
      </button>
      <div className={cx(s.sup, error && s.err)} id={supId}>
        {error || sup}
      </div>
    </div>
  );
}

/* ---------- spinner ---------- */

export function Spinner({ className }: { className?: string }) {
  return (
    <svg className={cx(s.spin, className)} viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
    </svg>
  );
}

/* ---------- copy ---------- */

async function writeClipboard(text: string) {
  try {
    if (navigator.clipboard && window.isSecureContext) return await navigator.clipboard.writeText(text);
  } catch {}
  // http://192.168.… and other insecure origins have no clipboard API.
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0";
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand("copy");
  } catch {}
  ta.remove();
}

/** A button that copies `text` and says "Copied" for a moment. */
export function CopyButton({
  text,
  label = "Copy",
  variant = "tonal",
  size = "sm",
  className,
  onCopied,
}: {
  text: string | (() => string);
  label?: string;
  variant?: "tonal" | "text" | "filled";
  size?: "sm" | "md";
  className?: string;
  onCopied?: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const t = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(t.current), []);
  return (
    <Button
      variant={variant}
      size={size}
      className={cx(copied && s.copied, className)}
      onClick={async (e) => {
        const btn = e.currentTarget;
        await writeClipboard(typeof text === "function" ? text() : text);
        btn.focus();
        setCopied(true);
        onCopied?.();
        clearTimeout(t.current);
        t.current = setTimeout(() => setCopied(false), 1800);
      }}
    >
      <Icon name={copied ? "check" : "content_copy"} />
      {copied ? "Copied" : label}
      <span className="sr" aria-live="polite">
        {copied ? "Copied" : ""}
      </span>
    </Button>
  );
}

/** A command in a box, with a Copy button. */
export function Snippet({ cmd, className }: { cmd: string; className?: string }) {
  return (
    <div className={cx(s.snippet, className)}>
      <code>{cmd}</code>
      <CopyButton text={cmd} />
    </div>
  );
}

export function CopyRows({ rows }: { rows: [label: string, value: string][] }) {
  return (
    <div className={s.copyrows}>
      {rows.map(([k, v]) => (
        <div className={s.copyrow} key={k}>
          <div>
            <span className={s.k}>{k}</span>
            <code className={s.vv}>{v}</code>
          </div>
          <CopyButton text={v} />
        </div>
      ))}
    </div>
  );
}

export function Code({ children }: { children: ReactNode }) {
  return <code className={s.ic}>{children}</code>;
}

/* ---------- state icons ---------- */

export type State = "ok" | "warn" | "err" | "run" | "wait" | "lock" | "todo" | "skip" | "off";

const STATE_SHAPE: Record<State, ShapeName> = {
  ok: "cookie12",
  warn: "flower",
  err: "sunny",
  run: "circle",
  wait: "circle",
  lock: "cookie4",
  todo: "cookie9",
  skip: "flower",
  off: "cookie9",
};
const STATE_TONE: Partial<Record<State, Tone>> = { ok: "green", warn: "amber", skip: "amber" };
const STATE_ICON: Record<State, IconName> = {
  ok: "check",
  warn: "priority_high",
  err: "error",
  run: "more_horiz",
  wait: "more_horiz",
  lock: "lock",
  todo: "more_horiz",
  skip: "redo",
  off: "toggle_off",
};
export const STATE_WORD: Record<State, string> = {
  ok: "Done",
  warn: "Later",
  err: "Fix",
  run: "Checking",
  wait: "Waiting",
  lock: "Locked",
  todo: "To do",
  skip: "Skipped",
  off: "Off",
};
export const stateTone = (st: State) => STATE_TONE[st];

/** A status-coloured M3 shape with a symbol on it. `tone`/`shape` override the state's own (extras use their own). */
export function StateIcon({
  state,
  icon,
  size,
  tone,
  shape,
  children,
}: {
  state: State;
  icon?: IconName;
  size?: number;
  tone?: Tone;
  shape?: ShapeName;
  children?: ReactNode;
}) {
  const t = tone ?? STATE_TONE[state];
  const muted = !t && state !== "err";
  return (
    <span
      className={cx(s.sx, state === "err" && !tone && s.err, muted && s.muted, state === "wait" && s.wait)}
      data-tone={t}
      style={size ? ({ "--sz": `${size}px` } as CSSProperties) : undefined}
    >
      <svg className={s.sh} viewBox="0 0 100 100" aria-hidden="true">
        <path d={shapePath(shape ?? STATE_SHAPE[state], 50, 50, 50)} />
      </svg>
      {children ?? (state === "run" ? <Spinner /> : <Icon name={icon ?? STATE_ICON[state]} fill className={s.sym} />)}
    </span>
  );
}
