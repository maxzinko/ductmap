import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage, type LegalSection } from "@/components/site/Legal";
import { CONTACT_EMAIL, LICENCE } from "@/components/site/links";

const title = "Terms of Service · Ductmap";
const description = "The rules for using Ductmap Cloud: acceptable use, your content, plans, payments and refunds, and the open-source code being separate from the service.";

export const metadata: Metadata = {
  title,
  description,
  openGraph: { title, description, type: "website", siteName: "Ductmap" },
  twitter: { card: "summary", title, description },
};

const mail = <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;

const sections: LegalSection[] = [
  {
    id: "service",
    title: "The service",
    body: (
      <p>
        Ductmap Cloud gives your product a public page with a roadmap, feature requests and a changelog, hosted by us at ductmap.com and ductmap.app, or on a board owner&apos;s own domain. By making
        an account or using a board&apos;s admin, you agree to these terms. If you use Ductmap for a company, you agree for it.
      </p>
    ),
  },
  {
    id: "plans",
    title: "Plans, and what they cost",
    body: (
      <>
        <p>
          Ductmap Cloud has two plans: Free, which costs nothing, and Pro. The <Link href="/pricing">Pricing</Link> page shows what each includes
          and what Pro costs. A new board starts with 14 days of Pro, free and without a card. When the trial ends, the board moves to Free unless
          you upgrade. Nothing costs money unless you choose Pro.
        </p>
        <p>Ductmap Cloud is new, so features may change, and things may break. When they do, we fix them as fast as we can.</p>
      </>
    ),
  },
  {
    id: "payments",
    title: "Payments, cancelling and refunds",
    body: (
      <>
        <p>
          Pro is a monthly or yearly subscription that renews automatically until you cancel. It&apos;s sold through Stripe: Stripe is the
          reseller, under its Link name. It takes the payment, handles any sales tax or VAT, and sends your receipts. If we change the price of a plan
          you&apos;re on, we&apos;ll email you at least 30 days before you&apos;re charged the new one.
        </p>
        <p>
          You can cancel at any time, and your board keeps Pro until the end of the period you paid for. If you ask within 14 days of a payment, you get
          it back in full: write to {mail}, or ask Link&apos;s support. After a cancel or a refund, the board moves to Free, and nothing on it is
          deleted.
        </p>
      </>
    ),
  },
  {
    id: "account",
    title: "Your account",
    body: (
      <p>
        Keep your email account safe: anyone who can read your email can sign in as you. You&apos;re responsible for what your team does on your boards, and
        the board&apos;s owner decides who&apos;s on the team.
      </p>
    ),
  },
  {
    id: "content",
    title: "Your content",
    body: (
      <p>
        What you and your visitors put on a board stays yours and theirs. You let us store it, show it on your board and send your board&apos;s emails, only to
        run the service. You can export it or delete it at any time; the <Link href="/privacy">Privacy Policy</Link> says how.
      </p>
    ),
  },
  {
    id: "use",
    title: "Acceptable use",
    body: (
      <>
        <p>Don&apos;t use Ductmap to:</p>
        <ul>
          <li>send spam, or email people who didn&apos;t ask for it. Visitors&apos; email addresses are for the updates they signed up for.</li>
          <li>harass or abuse anyone, on a board or through its emails.</li>
          <li>post anything illegal, malware, or content that breaks someone else&apos;s rights.</li>
          <li>pretend to be another person, product or company, or make a board that passes for someone else&apos;s.</li>
          <li>attack, overload or probe the service, or get around its limits.</li>
        </ul>
      </>
    ),
  },
  {
    id: "suspension",
    title: "Suspending boards",
    body: (
      <p>
        If a board breaks these rules, we may hide or suspend it, and in serious cases delete it. Where we can, we&apos;ll tell the owner first and give them a
        chance to fix it or export their data.
      </p>
    ),
  },
  {
    id: "open-source",
    title: "The open-source code",
    body: (
      <p>
        Ductmap&apos;s code is open source under the <a href={LICENCE}>AGPL-3.0</a>. That licence covers the code; these terms cover the hosted service. You can
        run your own copy instead. These terms don&apos;t apply to it, and we don&apos;t run it for you.
      </p>
    ),
  },
  {
    id: "as-is",
    title: "No guarantees",
    body: (
      <p>
        We work hard to keep Ductmap running and your data safe, but the service is provided &quot;as is&quot;, without warranties of any kind. As far as the
        law allows, we aren&apos;t liable for indirect losses, or for lost profits or data, and for anything else we&apos;re liable for at most what you paid
        us in the 12 months before the claim. Keep an export of anything you can&apos;t afford to lose.
      </p>
    ),
  },
  {
    id: "ending",
    title: "Leaving, or closing",
    body: (
      <p>
        You can stop using Ductmap at any time: export your board, then delete it. If we ever close Ductmap Cloud, we&apos;ll email you well before, so you have
        time to export everything, and refund the unused part of any yearly plan.
      </p>
    ),
  },
  {
    id: "law",
    title: "The law that applies",
    body: (
      <p>
        These terms are governed by the laws of Ontario and the federal laws of Canada that apply there. Disputes go to the courts of Ontario. If you use
        Ductmap as a consumer, this takes nothing away from the protections and the courts the law where you live gives you. How we process personal data for
        your board is in the <Link href="/dpa">Data Processing Agreement</Link>, part of these terms.
      </p>
    ),
  },
  {
    id: "changes",
    title: "Changes to these terms",
    body: <p>When we change these terms, we&apos;ll email account holders before the changes take effect, and update the date at the top.</p>,
  },
  {
    id: "contact",
    title: "Contact",
    body: (
      <p>
        {/* TODO(legal): a postal address, once there is one to publish. */}
        Ductmap Cloud is run by Maksym Zinko, in Ontario, Canada. Questions about these terms: {mail}.
      </p>
    ),
  },
];

/** ductmap.com/terms. Cloud only: the proxy answers it with the 404 on self-hosted instances and boards' hosts. */
export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of Service"
      updated={{ iso: "2026-12-11", label: "11 December 2026" }}
      lede="The rules for using Ductmap Cloud, the hosted service. Plain and short, like the product."
      sections={sections}
    />
  );
}
