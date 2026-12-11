"use client";

import {
  createContext,
  use,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import type { Tone } from "@/lib/view";
import { Icon, type IconName } from "./Icon";
import styles from "./Menu.module.css";

/**
 * An anchored M3 menu: the ⋮ menu on a card, a status picker, the account menu (prototypes 30, 32).
 *
 *   <Menu
 *     label="Actions for Dark mode"
 *     trigger={(p) => (
 *       <button {...p} className={iconButtonClass()} aria-label="More actions for Dark mode">
 *         <Icon name="more_vert" />
 *       </button>
 *     )}
 *   >
 *     <MenuLabel>Move to</MenuLabel>
 *     <MenuItem icon={<StatusGlyph kind="planned" />} tone="blue" checked={status === "planned"} onSelect={…}>Planned</MenuItem>
 *     <MenuSeparator />
 *     <MenuItem icon="edit" onSelect={edit}>Edit</MenuItem>
 *     <MenuItem icon="delete" danger onSelect={remove}>Delete</MenuItem>
 *   </Menu>
 *
 * `trigger` gets the props to spread on your button (ref, click and arrow-key handlers, aria-haspopup/expanded).
 * Opening focuses the checked item, else the first. Arrow keys, Home and End move; Escape closes and focuses the
 * trigger; Tab closes and moves on from the trigger; a click outside, a resize or a long scroll closes it. Choosing an
 * item closes the menu, puts focus back on the trigger, then calls `onSelect` (so a dialog it opens returns focus to
 * the trigger too). Any other children (a header, say) are shown as they are.
 */
export function Menu({
  label,
  trigger,
  children,
  align = "end",
  className,
}: {
  /** The menu's accessible name. */
  label: string;
  trigger: (props: MenuTriggerProps) => ReactNode;
  children: ReactNode;
  /** Which edge of the trigger the menu lines up with. */
  align?: "start" | "end" | "center";
  className?: string;
}) {
  const [open, setOpen] = useState<false | "first" | "last">(false);
  const button = useRef<HTMLButtonElement | null>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [host, setHost] = useState<Element | null>(null);
  const [place, setPlace] = useState<CSSProperties>({ visibility: "hidden" });
  const id = useId();

  const close = useCallback((refocus: boolean) => {
    setOpen(false);
    if (refocus) button.current?.focus({ preventScroll: true });
  }, []);

  const show = (at: "first" | "last") => {
    // Inside a modal <dialog> the menu must live in the dialog too, or the dialog makes it inert.
    setHost(button.current?.closest("dialog") ?? document.body);
    setPlace({ visibility: "hidden" });
    setOpen(at);
  };

  // Place it under the trigger (or above, if there's no room below), inside the viewport, then focus an item.
  useLayoutEffect(() => {
    const m = menu.current;
    const b = button.current;
    if (!open || !m || !b) return;
    const r = b.getBoundingClientRect();
    const w = m.offsetWidth;
    const h = m.offsetHeight;
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const want = align === "start" ? r.left : align === "center" ? r.left + r.width / 2 - w / 2 : r.right - w;
    const left = Math.min(Math.max(8, want), vw - w - 8);
    let top = r.bottom + 6;
    let up = false;
    if (top + h > vh - 8 && r.top - h - 6 > 8) {
      top = r.top - h - 6;
      up = true;
    }
    top = Math.max(8, Math.min(top, vh - h - 8));
    const side = align === "center" ? "center" : left + w / 2 < r.left + r.width / 2 ? "right" : "left";
    // Measuring the menu and placing it before paint is what a layout effect is for. The styles go on the node
    // straight away too: a hidden item can't take focus, and the state update only lands after this effect.
    const at = { left, top, "--mo": `${up ? "bottom" : "top"} ${side}` } as CSSProperties;
    m.style.visibility = "";
    m.style.left = `${left}px`;
    m.style.top = `${top}px`;
    setPlace(at);
    const all = items(m);
    const target = open === "last" ? all[all.length - 1] : (all.find((el) => el.getAttribute("aria-checked") === "true") ?? all[0]);
    target?.focus({ preventScroll: true });
  }, [open, align]);

  useEffect(() => {
    if (!open) return;
    const y = window.scrollY;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!menu.current?.contains(t) && !button.current?.contains(t)) close(false);
    };
    const onResize = () => close(false);
    const onScroll = () => Math.abs(window.scrollY - y) > 48 && close(false);
    document.addEventListener("pointerdown", onDown, true);
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onScroll);
    };
  }, [open, close]);

  const onMenuKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const all = items(e.currentTarget);
    const i = all.indexOf(document.activeElement as HTMLElement);
    const go = (k: number) => {
      e.preventDefault();
      all[(k + all.length) % all.length]?.focus();
    };
    if (e.key === "ArrowDown") go(i + 1);
    else if (e.key === "ArrowUp") go(i < 0 ? -1 : i - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(all.length - 1);
    else if (e.key === "Escape") {
      // Don't let it reach a <dialog> the menu sits in: Escape closes the menu, not the dialog.
      e.preventDefault();
      e.stopPropagation();
      close(true);
    } else if (e.key === "Tab") {
      // Back to the trigger, then the browser's Tab carries on from there.
      close(true);
    } else if (e.key.length === 1 && /\S/.test(e.key)) {
      // Type-ahead: the next item starting with that letter.
      const ch = e.key.toLowerCase();
      const order = [...all.slice(i + 1), ...all.slice(0, i + 1)];
      const hit = order.find((el) => el.textContent?.trim().toLowerCase().startsWith(ch));
      if (hit) {
        e.preventDefault();
        hit.focus();
      }
    }
  };

  const triggerProps: MenuTriggerProps = {
    ref: button,
    "aria-haspopup": "menu",
    "aria-expanded": !!open,
    "aria-controls": open ? id : undefined,
    onClick: () => (open ? close(false) : show("first")),
    onKeyDown: (e) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        show(e.key === "ArrowDown" ? "first" : "last");
      }
    },
  };

  return (
    <>
      {trigger(triggerProps)}
      {open &&
        host &&
        createPortal(
          <MenuContext value={close}>
            <div
              ref={menu}
              id={id}
              role="menu"
              aria-label={label}
              className={className ? `${styles.menu} ${className}` : styles.menu}
              style={place}
              onKeyDown={onMenuKey}
            >
              {children}
            </div>
          </MenuContext>,
          host,
        )}
    </>
  );
}

export type MenuTriggerProps = {
  ref: Ref<HTMLButtonElement>;
  "aria-haspopup": "menu";
  "aria-expanded": boolean;
  "aria-controls": string | undefined;
  onClick: () => void;
  onKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => void;
};

const MenuContext = createContext<(refocus: boolean) => void>(() => {});

const items = (menu: HTMLElement) =>
  [...menu.querySelectorAll<HTMLElement>('[role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"]')].filter(
    (el) => el.getAttribute("aria-disabled") !== "true",
  );

type ItemProps = {
  /** An icon name, or any node (a status glyph, an avatar). */
  icon?: IconName | ReactNode;
  children: ReactNode;
  /** A second, quieter line. */
  description?: ReactNode;
  /** Red text and icon: Delete, Remove. */
  danger?: boolean;
  /** Makes it a radio item (role menuitemradio) with a check when true: "Move to" a status. */
  checked?: boolean;
  /** A tonal palette for the icon (its strong colour). */
  tone?: Tone;
  disabled?: boolean;
  className?: string;
};

/**
 * One item. Give it `onSelect`, or `href` for a link, or `type="submit"` inside a <form> (Sign out). `onSelect`
 * runs after the menu has closed and the trigger has focus again.
 */
export function MenuItem({
  icon,
  children,
  description,
  danger,
  checked,
  tone,
  disabled,
  className,
  onSelect,
  href,
  type = "button",
}: ItemProps & { onSelect?: () => void; href?: string; type?: "button" | "submit" }) {
  const close = use(MenuContext);
  const common = {
    role: checked === undefined ? "menuitem" : "menuitemradio",
    "aria-checked": checked,
    "aria-disabled": disabled || undefined,
    "data-tone": tone,
    tabIndex: -1,
    className: [styles.item, danger && styles.danger, "sl", className].filter(Boolean).join(" "),
  } as const;
  const body = (
    <>
      {icon !== undefined && <span className={styles.ic}>{typeof icon === "string" ? <Icon name={icon as IconName} /> : icon}</span>}
      <span className={styles.text}>
        {children}
        {description && <small>{description}</small>}
      </span>
      {checked && <Icon name="check" className={styles.check} />}
    </>
  );

  if (href && !disabled)
    return (
      <Link {...common} href={href} onClick={() => close(false)}>
        {body}
      </Link>
    );
  return (
    <button
      {...common}
      type={type}
      onClick={(e) => {
        if (disabled) return e.preventDefault();
        if (type === "submit") return; // the form submits; the page moves on
        close(true);
        onSelect?.();
      }}
    >
      {body}
    </button>
  );
}

/** A thin line between groups of items. */
export function MenuSeparator() {
  return <div className={styles.sep} role="separator" />;
}

/** A small heading over a group of items ("Move to"). */
export function MenuLabel({ children }: { children: ReactNode }) {
  return (
    <div className={styles.label} role="presentation">
      {children}
    </div>
  );
}
