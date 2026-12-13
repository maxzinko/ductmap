import Link from "next/link";
import { DuctLockup } from "@/components/brand/DuctMark";
import { buttonClass } from "@/components/ui/Button";
import { CONTACT_EMAIL, DOCS, GitHubMark, LICENCE, REPO } from "./links";
import { ownBoard } from "./own-board";
import { ThemeModeSwitch } from "./ThemeModeSwitch";
import s from "./Site.module.css";

/** The site's footer: what Ductmap is, three columns of links, and the Auto / Light / Dark switch. */
export function SiteFooter() {
  return (
    <footer className={s.foot}>
      <div className={s.wrap}>
        <div className={s.footCard}>
          <div className={s.footTop}>
            <div className={s.footAbout}>
              <Link className={s.home} href="/" aria-label="Ductmap home">
                <DuctLockup size={30} />
              </Link>
              <p>A friendly public roadmap, feature requests with votes, and a changelog, on one page. Open source under AGPL-3.0.</p>
              <a className={buttonClass("outlined", "sm", s.footGh)} href={REPO}>
                <GitHubMark className={s.gh} />
                Star on GitHub
              </a>
            </div>
            <nav aria-labelledby="f-prod">
              <h2 id="f-prod">Product</h2>
              <ul>
                <li>
                  <Link href="/#product">How it works</Link>
                </li>
                <li>
                  <Link href="/pricing">Pricing</Link>
                </li>
                <li>
                  {/* Our own board, made with Ductmap: the live example the hero shows. */}
                  <a href={ownBoard().url}>Our roadmap</a>
                </li>
                <li>
                  <Link href="/start">Start free</Link>
                </li>
                <li>
                  <Link href="/sign-in">Sign in</Link>
                </li>
              </ul>
            </nav>
            <nav aria-labelledby="f-oss">
              <h2 id="f-oss">Open source</h2>
              <ul>
                <li>
                  <Link href="/#self-host">Self-hosting</Link>
                </li>
                <li>
                  <a href={DOCS}>Docs</a>
                </li>
                <li>
                  <a href={REPO}>GitHub</a>
                </li>
                <li>
                  <a href={LICENCE}>Licence (AGPL-3.0)</a>
                </li>
              </ul>
            </nav>
            <nav aria-labelledby="f-co">
              <h2 id="f-co">Company</h2>
              <ul>
                <li>
                  <a href={`mailto:${CONTACT_EMAIL}`}>Contact</a>
                </li>
                {/* TODO(launch): a "Status" link once there's a status page (/api/health is raw JSON for monitors). */}
                <li>
                  <Link href="/privacy">Privacy</Link>
                </li>
                <li>
                  <Link href="/terms">Terms</Link>
                </li>
                <li>
                  <Link href="/dpa">DPA</Link>
                </li>
              </ul>
            </nav>
          </div>
          <div className={s.footBot}>
            <span>© 2026 Ductmap. Made for teams who listen.</span>
            <ThemeModeSwitch />
          </div>
        </div>
      </div>
    </footer>
  );
}
