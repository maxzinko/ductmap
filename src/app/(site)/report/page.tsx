import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ReportForm } from "@/components/site/ReportForm";
import { CONTACT_EMAIL } from "@/components/site/links";
import s from "@/components/site/Site.module.css";
import r from "@/components/site/Report.module.css";

export const metadata: Metadata = {
  title: "Report a page · Ductmap",
  description: "Tell us about a page on Ductmap Cloud that's spam, a scam, illegal, or pretends to be someone else.",
  robots: { index: false, follow: false },
};

/**
 * ductmap.com/report, where a board's footer "Report" link goes (with the board's address in ?board=). Cloud only:
 * the proxy answers it with the 404 on self-hosted instances, and sends it here from a board's host.
 */
export default function ReportPage({ searchParams }: PageProps<"/report">) {
  return (
    <div className={`${s.wrap} ${r.page}`}>
      <header className={r.head}>
        <span className={s.eyebrow}>Trust &amp; safety</span>
        <h1>Report a page</h1>
        <p className={r.lede}>
          Seen a page on Ductmap that’s spam, a scam, illegal, or pretends to be someone else? Tell us and we’ll look into it. Breaking our{" "}
          <Link href="/terms#use">Terms</Link> gets a page taken down.
        </p>
      </header>
      <Suspense fallback={<ReportForm board="" />}>
        <Prefilled searchParams={searchParams} />
      </Suspense>
      <p className={r.foot}>
        Something about your own data on a board? Ask the board’s owner first. Anything else: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
      </p>
    </div>
  );
}

/** The form, with the address from a board's footer link filled in. */
async function Prefilled({ searchParams }: Pick<PageProps<"/report">, "searchParams">) {
  const board = (await searchParams).board;
  const value = (Array.isArray(board) ? board[0] : board) ?? "";
  return <ReportForm board={value.slice(0, 500)} />;
}
