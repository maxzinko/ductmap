"use client";

import { createContext, use, useId, type ReactNode } from "react";
import type { SettingsData } from "@/lib/server/admin-settings";
import type { ShapeName } from "@/lib/shapes";
import type { Tone } from "@/lib/view";
import { useSnackbar } from "../../ui/Snackbar";
import { Icon, type IconName } from "../../ui/Icon";
import cs from "../../ui/ConfirmDialog.module.css";
import { Dialog } from "../../ui/Dialog";
import { Deco, ShapeIcon } from "../../ui/Shapes";
import { Switch } from "../../ui/Switch";
import type { SectionId, Work } from "./model";
import s from "./Settings.module.css";

export { s as settingsStyles };

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

/** What every section gets: the data, the working copy and how to change it, and who is looking. */
export type Ctx = {
  data: SettingsData;
  work: Work;
  saved: Work;
  /** Changes the working copy (a draft clone is passed in; mutate it). The Save bar picks it up. */
  edit: (fn: (w: Work) => void) => void;
  readOnly: boolean;
  isOwner: boolean;
  go: (id: SectionId | null) => void;
  /** A paid feature on a plan without it: shows what Pro adds instead of changing. Never on a self-hosted board. */
  upsell: (what: string) => void;
};

export const SettingsContext = createContext<Ctx | null>(null);

export function useSettings(): Ctx {
  const c = use(SettingsContext);
  if (!c) throw new Error("useSettings needs <SettingsContext>");
  return c;
}

export const SECTION: Record<SectionId, { name: string; icon: IconName; tone: Tone; shape: [ShapeName, ShapeName]; lede: string }> = {
  general: { name: "General", icon: "storefront", tone: "violet", shape: ["cookie9", "flower"], lede: "Your product’s name, logo and colour. The public page is made from them." },
  roadmap: { name: "Roadmap", icon: "view_kanban", tone: "amber", shape: ["sunny", "verysunny"], lede: "The blocks on your roadmap, the areas items are grouped in, and what visitors see." },
  requests: { name: "Requests", icon: "lightbulb", tone: "blue", shape: ["flower", "clover8"], lede: "Who can post ideas, how duplicates get caught, and how you say no." },
  changelog: { name: "Changelog", icon: "new_releases", tone: "orange", shape: ["cookie12", "burst12"], lede: "How subscribers and voters hear about what shipped." },
  domain: { name: "Domain", icon: "language", tone: "cyan", shape: ["cookie7", "cookie9"], lede: "Where your public page lives." },
  team: { name: "Team", icon: "group", tone: "green", shape: ["clover4", "cookie4"], lede: "The people who help you run the board." },
  agents: {
    name: "AI agents",
    icon: "smart_toy",
    tone: "amber",
    shape: ["softburst", "cookie9"],
    lede: "Connect an AI assistant with an API key. It can read your board, and with the right key triage requests, move items and write changelog posts.",
  },
  integrations: { name: "Integrations", icon: "extension", tone: "pink", shape: ["softburst", "sunny"], lede: "Connect the tools you already use." },
  ai: { name: "AI", icon: "auto_awesome", tone: "violet", shape: ["burst12", "cookie12"], lede: "Optional smart features, powered by Gemini." },
  billing: { name: "Plan & billing", icon: "credit_card", tone: "blue", shape: ["cookie4", "clover4"], lede: "Your plan, invoices and how you pay." },
  smtp: { name: "Email", icon: "mail", tone: "cyan", shape: ["cookie9", "cookie7"], lede: "Your server sends sign-in links, “it shipped” emails and the digest." },
  data: { name: "Data", icon: "database", tone: "gray", shape: ["cookie7", "cookie12"], lede: "Take your data with you, bring some in, or delete the board." },
};

/** An M3 shape in a palette's container colour with a symbol on it (section icons, cards). */
export function Shp({ shape, icon, tone, className }: { shape: [ShapeName, ShapeName]; icon: IconName; tone: Tone; className?: string }) {
  return (
    <span className={cx(s.shp, className)} data-tone={tone} aria-hidden="true">
      <ShapeIcon shape={shape} />
      <Icon name={icon} fill />
    </span>
  );
}

/** A group: an accent title (and hint, action), then its rows. `raw` skips the grouped-list wrapper. */
export function Grp({
  title,
  hint,
  act,
  chip,
  id,
  hid,
  raw,
  children,
}: {
  title: string;
  hint?: ReactNode;
  act?: ReactNode;
  chip?: ReactNode;
  id?: string;
  hid?: string;
  raw?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={cx(s.grp, id && s.anchor)} id={id}>
      <div className={s.grpH}>
        <h3 id={hid} tabIndex={hid ? -1 : undefined}>
          {title}
        </h3>
        {chip}
        {act && <span className={s.grpAct}>{act}</span>}
        {hint && <p className={s.hint}>{hint}</p>}
      </div>
      {raw ? children : <div className={s.rows}>{children}</div>}
    </div>
  );
}

export function Row({ children, tight, className }: { children: ReactNode; tight?: boolean; className?: string }) {
  return <div className={cx(s.r, tight && s.rTight, className)}>{children}</div>;
}

/** A title and sub line on the left, a control on the right. */
export function Line({ id, title, sub, children }: { id: string; title: ReactNode; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className={s.line}>
      <div>
        <b id={id}>{title}</b>
        {sub && <small id={`${id}-d`}>{sub}</small>}
      </div>
      {children}
    </div>
  );
}

/** A switch row in a list of switches. */
export function Toggle({
  id,
  title,
  sub,
  on,
  onChange,
  disabled,
  locked,
}: {
  id: string;
  title: ReactNode;
  sub: ReactNode;
  on: boolean;
  onChange: () => void;
  disabled?: boolean;
  locked?: boolean;
}) {
  return (
    <div className={cx(s.trow, disabled && s.off)}>
      <div>
        <b id={id}>{title}</b>
        <small id={`${id}-d`}>{sub}</small>
      </div>
      <Switch checked={on} onChange={onChange} disabled={disabled} locked={locked} aria-labelledby={id} aria-describedby={`${id}-d`} />
    </div>
  );
}

export function Note({ icon, children, small, kind, className, id }: { icon: IconName; children: ReactNode; small?: boolean; kind?: "info" | "warn"; className?: string; id?: string }) {
  return (
    <p className={cx(s.note, small && s.noteSm, kind === "info" && s.info, kind === "warn" && s.warn, className)} id={id}>
      <Icon name={icon} />
      <span>{children}</span>
    </p>
  );
}

/** A radio card. Put several in `<div role="radiogroup" className={s.rcGrid}>`. */
export function RadioCard({
  checked,
  onSelect,
  icon,
  title,
  sub,
  disabled,
  title2,
}: {
  checked: boolean;
  onSelect: () => void;
  icon?: IconName;
  title: ReactNode;
  sub: ReactNode;
  disabled?: boolean;
  title2?: string;
}) {
  return (
    <button
      type="button"
      role="radio"
      className={cx(s.rc, "sl")}
      aria-checked={checked}
      aria-disabled={disabled || undefined}
      title={title2}
      onClick={() => !disabled && onSelect()}
      onKeyDown={(e) => {
        // Arrow keys move between the cards of a group, as in a radio group.
        if (!["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"].includes(e.key)) return;
        const all = [...(e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="radio"]:not([aria-disabled="true"])') ?? [])];
        const k = all.indexOf(e.currentTarget);
        const next = all[(k + (e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1) + all.length) % all.length];
        if (next) {
          e.preventDefault();
          next.focus();
          next.click();
        }
      }}
    >
      <span className={s.rd} aria-hidden="true" />
      <span>
        <b>
          {icon && <Icon name={icon} />}
          {title}
        </b>
        <small>{sub}</small>
      </span>
    </button>
  );
}

/** "Pro": a paid feature on the free cloud plan. Self-hosted and paid boards never see it. */
export function PaidChip({ what }: { what: string }) {
  const { data, upsell } = useSettings();
  if (data.plan !== "free") return null;
  return (
    <button type="button" className={s.paid} onClick={() => upsell(what)} aria-label="Pro feature. See what Pro includes">
      <Icon name="lock" />
      Pro
    </button>
  );
}

export const isLocked = (data: SettingsData) => data.plan === "free";

/** The snackbar, for sections. */
export const useSnack = () => useSnackbar();

/**
 * A dialog in the confirm dialog's look (a tonal or red hero, details, a footer) for the cases it can't cover: three
 * choices (leaving with unsaved changes), or a field to fill before the action is allowed (deleting the board).
 */
export function TonalDialog({
  open,
  onClose,
  title,
  body,
  tone = "violet",
  destructive,
  children,
  foot,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  body?: ReactNode;
  tone?: Tone;
  destructive?: boolean;
  children?: ReactNode;
  foot: ReactNode;
}) {
  const id = useId();
  return (
    <Dialog open={open} onClose={onClose} labelledBy={id} className={cs.modal}>
      <div className={cx(cs.hero, destructive && cs.danger)} data-tone={destructive ? undefined : tone} data-morph={destructive ? undefined : ""}>
        {!destructive && <Deco shape={["sunny", "verysunny"]} className={cs.deco} />}
        <h2 id={id}>{title}</h2>
        {body && <div className={cs.text}>{body}</div>}
      </div>
      {children && <div className={cs.body}>{children}</div>}
      <div className={cs.foot}>{foot}</div>
    </Dialog>
  );
}
