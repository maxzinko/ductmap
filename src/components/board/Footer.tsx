import type { Tone } from "@/lib/view";
import { badgeHref } from "@/lib/badge";
import { Logo } from "./Logo";
import styles from "./Footer.module.css";

/**
 * `badge`: "made with Ductmap", from `showsBadge`. `report`: in the cloud, where the small "Report" link at the end
 * goes (the report form with this board's address, see boardReport); null self-hosted, where the owner runs the server.
 */
export function Footer({
  name,
  slug,
  tones,
  logoUrl,
  dock,
  badge,
  report,
}: {
  name: string;
  slug: string;
  tones: Tone[];
  logoUrl: string | null;
  dock: boolean;
  badge: boolean;
  report: string | null;
}) {
  return (
    <>
      <footer className={styles.foot}>
        <Logo tones={tones} logoUrl={logoUrl} small />
        <span>
          {name}’s product map
          {badge && (
            <>
              , made with{" "}
              <a className={styles.badge} href={badgeHref(slug)}>
                Ductmap
              </a>
            </>
          )}
        </span>
        {report && (
          <a className={styles.report} href={report} rel="nofollow">
            Report
          </a>
        )}
      </footer>
      {/* phone: the opaque safe area the Suggest FAB sits in */}
      {dock && <div className={styles.dock} aria-hidden="true" />}
    </>
  );
}
