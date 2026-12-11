import { DuctLockup } from "@/components/brand/DuctMark";
import { notFoundStyles as s } from "@/components/notfound/NotFound";
import { buttonClass } from "@/components/ui/Button";
import { brandCss, DEFAULT_BRAND } from "@/lib/palette";

// Read at build time, like the site's pages (app/(site)/layout.tsx): the cloud builds with APP_URL set.
const raw = process.env.APP_URL;
const APP_URL = raw && URL.canParse(raw) ? raw.replace(/\/+$/, "") : "";

/**
 * A suspended board's pages (src/proxy.ts sends them to app/unavailable): neutral on purpose. It doesn't name the
 * board or say why, to visitors or to search engines. The team can still sign in on the app's host, where the admin
 * says what happened, and export their data.
 */
export default function Unavailable() {
  return (
    <>
      <style>{brandCss(DEFAULT_BRAND)}</style>
      <header className={s.dtop}>
        <span className={s.home}>
          <DuctLockup size={28} />
        </span>
      </header>
      <main className={s.main}>
        <div className={s.big}>
          <div className={s.in}>
            <h1 tabIndex={-1}>This page isn’t available</h1>
            <p className={s.lede}>There’s nothing to show at this address right now.</p>
            <div className={s.row}>
              <a className={buttonClass("text")} href={`${APP_URL}/sign-in?next=/admin`}>
                Run this page? Sign in
              </a>
            </div>
          </div>
        </div>
      </main>
    </>
  );
}
