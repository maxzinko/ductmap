import type { Metadata } from "next";
import Link from "next/link";
import { ThemeToggle } from "@/components/board/ThemeToggle";
import { DuctLockup } from "@/components/brand/DuctMark";
import { NotFoundBody, notFoundStyles as s } from "@/components/notfound/NotFound";
import { buttonClass } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { brandCss, DEFAULT_BRAND } from "@/lib/palette";

export const metadata: Metadata = { title: "Page not found · Ductmap" };

/**
 * The 404 for Ductmap's own pages (admin, sign-in, anything unknown), in Ductmap's chrome and colours. Fully static,
 * so an unknown address gets a real 404 status. A public board's misses have their own (app/s/[host]/not-found.tsx).
 */
export default function NotFound() {
  return (
    <>
      <style>{brandCss(DEFAULT_BRAND)}</style>
      <header className={s.dtop}>
        <Link className={s.home} href="/" aria-label="Ductmap home">
          <DuctLockup size={28} />
        </Link>
        <ThemeToggle />
        <Link className={buttonClass("tonal")} href="/sign-in">
          Sign in
        </Link>
      </header>
      <main className={s.main}>
        <NotFoundBody
          lede="We looked everywhere. The link may be old, or have a typo in it."
          actions={
            <>
              <Link className={buttonClass("filled")} href="/">
                <Icon name="home" />
                Go to the home page
              </Link>
              <Link className={buttonClass("tonal")} href="/admin">
                Open the admin
              </Link>
            </>
          }
        />
      </main>
    </>
  );
}
