import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage, type LegalSection } from "@/components/site/Legal";
import { CONTACT_EMAIL } from "@/components/site/links";

const title = "Data Processing Agreement · Ductmap";
const description =
  "How Ductmap Cloud processes personal data for board owners: what it covers, how it's protected, who helps us, breaches, deletion and transfers. Part of the Terms, nothing to sign.";

export const metadata: Metadata = {
  title,
  description,
  openGraph: { title, description, type: "website", siteName: "Ductmap" },
  twitter: { card: "summary", title, description },
};

const mail = <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;

/**
 * The data processing agreement (GDPR article 28, UK GDPR, PIPEDA) between a board's owner (the controller) and Ductmap
 * Cloud (the processor), for the board's visitors' data. Part of the Terms, so there's nothing to sign.
 * Its processors are the Privacy Policy's "Who helps us run it" that touch visitors' data (not sign-in or payments);
 * change both together.
 */
const sections: LegalSection[] = [
  {
    id: "scope",
    title: "What this covers",
    body: (
      <>
        <p>
          When you run a board on Ductmap Cloud, people give it personal data: visitors confirm an email address to vote, post a request or follow the changelog.
          For that data you (the board&apos;s owner) are the controller, and we are the processor: we handle it for you, to run your board.
        </p>
        <p>
          This agreement sets out how we do that, as the GDPR, the UK GDPR and Canada&apos;s PIPEDA ask. It&apos;s part of the{" "}
          <Link href="/terms">Terms of Service</Link> and applies to every board on Ductmap Cloud from the day it&apos;s made, so there&apos;s nothing to sign. If
          you need a signed copy, email {mail}.
        </p>
        <p>
          It doesn&apos;t cover data we hold as a controller ourselves, like your and your teammates&apos; accounts and your billing details. The{" "}
          <Link href="/privacy">Privacy Policy</Link> covers those. Self-hosted Ductmap is your own server: we never see its data, so this doesn&apos;t apply to it.
        </p>
      </>
    ),
  },
  {
    id: "processing",
    title: "The processing",
    body: (
      <ul>
        <li>
          <b>Whose data:</b> your board&apos;s visitors.
        </li>
        <li>
          <b>What data:</b> visitors&apos; email addresses, the names they give, their votes, requests and email preferences, and the IP address and browser
          of requests to your board, in our host&apos;s logs. No special categories of data are asked for. If someone writes them into a request, that&apos;s their
          choice and your data to moderate.
        </li>
        <li>
          <b>What we do with it:</b> store it, show it on your board and in its admin, send the emails your board sends (confirmation codes, updates on
          requests, the changelog), and back it up. Only to run your board, and never to sell, advertise or train AI models.
        </li>
        <li>
          <b>For how long:</b> while your board exists, then as described under &quot;When it ends&quot; below.
        </li>
      </ul>
    ),
  },
  {
    id: "instructions",
    title: "Your instructions",
    body: (
      <p>
        We process the data only on your instructions: what you set up and do in your board&apos;s admin, your settings, and these terms. If the law makes us do
        anything else with it, we&apos;ll tell you first, unless the law forbids that. If we think an instruction breaks data protection law, we&apos;ll tell you.
      </p>
    ),
  },
  {
    id: "security",
    title: "Keeping it safe",
    body: (
      <>
        <p>We take measures that fit the data and the risk, and keep them up as the service changes:</p>
        <ul>
          <li>
            Data is encrypted in transit (HTTPS and TLS). The database server is reachable from outside only over TLS, by the app&apos;s own account; its disk
            isn&apos;t encrypted, so the database is protected by who can get into the server, not by encryption at rest.
          </li>
          <li>
            Access to the production data is limited to the person who runs Ductmap Cloud and the tools they use to run it. Anyone we ever give access is bound to
            keep it confidential.
          </li>
          <li>Visitors&apos; confirmation codes and links, invite links and API keys are stored as hashes, not in readable form.</li>
          <li>
            A daily backup stays on the database server for two weeks. A nightly backup off the server is encrypted (AES-256) by the job that makes it, before
            it&apos;s stored, and kept about 30 days.
          </li>
          <li>Rate limits and abuse checks protect boards and their visitors from floods of email and spam.</li>
        </ul>
      </>
    ),
  },
  {
    id: "processors",
    title: "Who helps us",
    body: (
      <>
        <p>You agree that we use these sub-processors, each only for the job listed:</p>
        <ul>
          <li>
            <b>Vercel</b> (United States; the app runs on its servers in Stockholm, Sweden) hosts the app, keeps request logs, and stores uploaded images and the encrypted
            backups.
          </li>
          <li>
            <b>Hetzner</b> (Germany) provides the server the Postgres database runs on, in Helsinki, Finland.
          </li>
          <li>
            <b>GitHub</b> (United States) runs the nightly backup job, which reads the database and encrypts the copy before storing it.
          </li>
          <li>
            <b>Resend</b> sends the email, from its EU region.
          </li>
          <li>
            <b>ImprovMX</b> and <b>Google</b> (Gmail), for email sent to us, which can include a request about a visitor&apos;s data.
          </li>
          <li>
            <b>Google Gemini</b>, only when someone on your team presses &quot;Draft with AI&quot; in the changelog composer. It gets your board&apos;s name and
            tagline and the items picked for that post, never visitors&apos; names or email addresses.
          </li>
        </ul>
        <p>
          Each one handles the data under its own data protection terms, and only for the job listed. We&apos;ll email board owners at least 30 days before we add or
          replace one. If you object for a good data protection reason, tell us: we&apos;ll look for a way around it, and if there isn&apos;t one, you can export your
          board and leave, with any unused part of a yearly plan refunded. We stay responsible for what our sub-processors do.
        </p>
      </>
    ),
  },
  {
    id: "transfers",
    title: "Where the data lives",
    body: (
      <p>
        Your board&apos;s database is in the EU (Helsinki, Finland). Ductmap Cloud is run from Canada, which the European Commission recognises as giving adequate
        protection. Where a sub-processor handles data outside the EU or Canada, mainly in the United States, the transfer is covered by the EU&apos;s standard
        contractual clauses or the EU–US Data Privacy Framework, as that provider offers.
      </p>
    ),
  },
  {
    id: "rights",
    title: "Helping you with requests",
    body: (
      <p>
        Visitors can see what your board holds about them, choose which emails they get and delete their data themselves, from the preferences link in the
        updates your board emails them. You can export everything and delete the whole board in the admin. To erase one visitor for them, or for anything more, email {mail} and
        we&apos;ll do it. If someone asks us directly, we&apos;ll pass it to you and help you answer it. We&apos;ll also help with a data protection impact assessment or a question from a regulator, as far as it&apos;s about our
        part.
      </p>
    ),
  },
  {
    id: "breaches",
    title: "If something goes wrong",
    body: (
      <p>
        If we learn of a breach that affects your board&apos;s personal data, we&apos;ll email the board&apos;s owners without undue delay, and within 72 hours. The
        email says what happened, what data and how many people it may touch, what we&apos;ve done about it, and who to ask. We&apos;ll send more as we learn more,
        and help you with any notice you have to give.
      </p>
    ),
  },
  {
    id: "ending",
    title: "When it ends",
    body: (
      <p>
        You can export your board at any time in Settings. When you delete it, its content, votes and visitors are deleted from the database at once, and from the
        backups as they age out, within about 30 days. Images uploaded to it aren&apos;t removed with it yet: email {mail} and we&apos;ll delete them. We keep only
        what the law makes us keep, like billing records, and that isn&apos;t your visitors&apos; data.
      </p>
    ),
  },
  {
    id: "audits",
    title: "Checking on us",
    body: (
      <p>
        Ask {mail} and we&apos;ll give you what you need to see that we keep to this agreement: answers to a security questionnaire, and our sub-processors&apos;
        own reports and certifications. If a regulator requires more, or a breach gives a real reason, an audit by you or an auditor you choose can follow, with
        reasonable notice, during working hours, at your cost, and under a duty of confidentiality.
      </p>
    ),
  },
  {
    id: "general",
    title: "The rest",
    body: (
      <p>
        If this agreement and the Terms disagree about personal data, this agreement wins. Where the GDPR or another data protection law requires something that
        isn&apos;t written here, that requirement applies. Otherwise this agreement is governed by the same law as the Terms. We&apos;ll email board owners before
        changing it. Ductmap Cloud is run by Maksym Zinko. Questions: {mail}.
      </p>
    ),
  },
];

/** ductmap.com/dpa. Cloud only: the proxy answers it with the 404 on self-hosted instances and boards' hosts. */
export default function DpaPage() {
  return (
    <LegalPage
      title="Data Processing Agreement"
      updated={{ iso: "2026-12-17", label: "17 December 2026" }}
      lede="How we handle your board's visitors' data for you. Part of the Terms of Service, so there's nothing to sign."
      sections={sections}
    />
  );
}
