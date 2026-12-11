import type { Metadata } from "next";
import { SiteFooter } from "@/components/site/SiteFooter";
import { SiteHeader } from "@/components/site/SiteHeader";
import s from "@/components/site/Site.module.css";
import { Ripples } from "@/components/ui/Ripples";
import { brandCss, DEFAULT_BRAND } from "@/lib/palette";

/**
 * Ductmap's own site in the cloud: the home page and pricing (prototypes 35 and 36), in Ductmap's colours.
 * Only the cloud's app host reaches these pages: the proxy sends / to the board everywhere else, and /pricing to the
 * 404. So they never read the mode themselves and stay fully static.
 */
// The link preview (opengraph-image.png, from brand/og) needs an absolute URL. These pages only run on the cloud's app
// host, which is APP_URL (instance.ts reads the same variable; importing it here would pull the database into a
// static page).
// It's read at build time, so the cloud's build needs APP_URL; a missing or malformed value falls back to localhost
// instead of failing the build (self-hosted builds prerender these pages too, though they never serve them).
const APP_URL = process.env.APP_URL;
export const metadata: Metadata = {
  metadataBase: new URL(APP_URL && URL.canParse(APP_URL) ? APP_URL : "http://localhost:3000"),
};

export default function SiteLayout({ children }: LayoutProps<"/">) {
  return (
    <div className={s.site}>
      <style>{brandCss(DEFAULT_BRAND)}</style>
      <SiteHeader />
      <main id="main" className={s.main}>
        {children}
      </main>
      <SiteFooter />
      <Ripples />
    </div>
  );
}
