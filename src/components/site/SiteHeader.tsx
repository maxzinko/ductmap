"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { ThemeToggle } from "@/components/board/ThemeToggle";
import { DuctLockup } from "@/components/brand/DuctMark";
import { buttonClass, iconButtonClass } from "@/components/ui/Button";
import { Icon, type IconName } from "@/components/ui/Icon";
import { DOCS, GitHubMark, REPO } from "./links";
import s from "./Site.module.css";

const subscribeScroll = (on: () => void) => {
  window.addEventListener("scroll", on, { passive: true });
  return () => window.removeEventListener("scroll", on);
};
const scrolledNow = () => window.scrollY > 4;
const notScrolled = () => false;

type NavLink = { href: string; label: string; icon: IconName | "github"; external?: boolean };
const LINKS: NavLink[] = [
  { href: "/#product", label: "Product", icon: "view_kanban" },
  { href: "/pricing", label: "Pricing", icon: "sell" },
  { href: DOCS, label: "Docs", icon: "menu_book", external: true },
  { href: REPO, label: "GitHub", icon: "github", external: true },
];

function NavA({ link, className, current, onClick, children }: { link: NavLink; className: string; current: boolean; onClick?: () => void; children: ReactNode }) {
  if (link.external) {
    return (
      <a className={className} href={link.href} onClick={onClick}>
        {children}
      </a>
    );
  }
  return (
    <Link className={className} href={link.href} aria-current={current ? "page" : undefined} onClick={onClick}>
      {children}
    </Link>
  );
}

/**
 * The site's top bar: the Ductmap lockup, the page links in a pill, the theme switch, Sign in and Start free. It
 * turns translucent once the page scrolls. Below 900px the links move into a menu sheet (a native modal dialog).
 */
export function SiteHeader() {
  const path = usePathname();
  const scrolled = useSyncExternalStore(subscribeScroll, scrolledNow, notScrolled);
  const menu = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);

  const show = () => {
    const d = menu.current;
    if (!d || d.open) return;
    d.showModal();
    setOpen(true);
    requestAnimationFrame(() => (d.dataset.open = ""));
  };
  const hide = () => {
    const d = menu.current;
    if (!d?.open) return;
    delete d.dataset.open;
    setOpen(false);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.setTimeout(() => d.close(), reduced ? 0 : 220);
  };

  // The sheet is for narrow screens only: widening the window closes it.
  useEffect(() => {
    const wide = window.matchMedia("(min-width: 901px)");
    const onWide = () => {
      const d = menu.current;
      if (wide.matches && d?.open) {
        delete d.dataset.open;
        d.close();
        setOpen(false);
      }
    };
    wide.addEventListener("change", onWide);
    return () => wide.removeEventListener("change", onWide);
  }, []);

  const icon = (l: NavLink) => (l.icon === "github" ? <GitHubMark className={s.gh} /> : <Icon name={l.icon} />);

  return (
    <>
      <a className={s.skip} href="#main">
        Skip to content
      </a>
      <header className={s.nav} data-scrolled={scrolled ? "" : undefined}>
        <div className={`${s.wrap} ${s.navIn}`}>
          <Link className={s.home} href="/" aria-label="Ductmap home">
            <DuctLockup size={30} />
          </Link>
          <nav className={s.links} aria-label="Main">
            {LINKS.map((l) => (
              <NavA key={l.label} link={l} className={`${s.nl} sl`} current={path === l.href}>
                {l.icon === "github" && <GitHubMark className={s.gh} />}
                {l.label}
              </NavA>
            ))}
          </nav>
          <div className={s.act}>
            <span className={s.theme}>
              <ThemeToggle />
            </span>
            <Link className={buttonClass("text", "md", s.signIn)} href="/sign-in">
              Sign in
            </Link>
            <Link className={buttonClass("filled", "md", s.start)} href="/start">
              Start free
            </Link>
            <button type="button" className={iconButtonClass(s.menuBtn)} aria-label="Menu" aria-expanded={open} aria-controls="site-menu" onClick={show}>
              <Icon name="menu" />
            </button>
          </div>
        </div>
      </header>
      <dialog
        ref={menu}
        id="site-menu"
        className={s.menu}
        aria-label="Menu"
        onCancel={(e) => {
          e.preventDefault();
          hide();
        }}
        onClick={(e) => {
          // a click on the backdrop lands on the dialog itself
          if (e.target === e.currentTarget) hide();
        }}
      >
        <div className={s.menuHead}>
          <Link className={s.home} href="/" aria-label="Ductmap home" onClick={hide}>
            <DuctLockup size={28} />
          </Link>
          <div>
            {/* The top bar's switch handles Shift+D; a second listener would cancel it out. */}
            <ThemeToggle shortcut={false} />
            <button type="button" className={iconButtonClass()} aria-label="Close menu" onClick={hide}>
              <Icon name="close" />
            </button>
          </div>
        </div>
        <ul className={s.menuList}>
          {LINKS.map((l) => (
            <li key={l.label}>
              <NavA link={l} className={`${s.ml} sl`} current={path === l.href} onClick={hide}>
                {icon(l)}
                {l.label}
              </NavA>
            </li>
          ))}
        </ul>
        <div className={s.menuCta}>
          <Link className={buttonClass("outlined")} href="/sign-in" onClick={hide}>
            Sign in
          </Link>
          <Link className={buttonClass("filled")} href="/start" onClick={hide}>
            Start free
          </Link>
        </div>
      </dialog>
    </>
  );
}
