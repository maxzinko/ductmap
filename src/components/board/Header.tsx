import Link from "next/link";
import type { Section, Tone } from "@/lib/view";
import { Logo } from "./Logo";
import { NavTabs } from "./NavTabs";
import { SuggestButton } from "./SuggestButton";
import { ThemeToggle } from "./ThemeToggle";
import { TopBar } from "./TopBar";
import styles from "./Header.module.css";

/** The top app bar: the board's mark and name, the section tabs, the theme switch and "Suggest a feature". */
export function Header({
  name,
  logoUrl,
  tones,
  sections,
}: {
  name: string;
  logoUrl: string | null;
  tones: Tone[];
  sections: Record<Section, boolean>;
}) {
  return (
    <TopBar>
      <div className={styles.in}>
        <Link className={styles.brand} href="/" aria-label={`${name} product map, home`}>
          <Logo tones={tones} logoUrl={logoUrl} />
          <span className={styles.name}>{name}</span>
          <span className={styles.kicker}>Product map</span>
        </Link>
        <NavTabs sections={sections} className={styles.tabs} />
        <div className={styles.actions}>
          <ThemeToggle />
          {sections.requests && <SuggestButton className={styles.suggest} labelClassName={styles.suggestLabel} />}
        </div>
      </div>
    </TopBar>
  );
}

/** What shows in place of the bar while the board loads (first visit to a host only). */
export function HeaderFallback() {
  return (
    <header className={styles.top}>
      <div className={`${styles.in} ${styles.fallback}`} />
    </header>
  );
}
