import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage, LegalTable, type LegalSection } from "@/components/site/Legal";
import { CONTACT_EMAIL } from "@/components/site/links";

const title = "Privacy Policy · Ductmap";
const description = "What Ductmap Cloud collects, why, who helps us run it, and how to export or delete your data. No ads, no tracking cookies.";

export const metadata: Metadata = {
  title,
  description,
  openGraph: { title, description, type: "website", siteName: "Ductmap" },
  twitter: { card: "summary", title, description },
};

const mail = <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;

/*
 * Every fact here comes from the code; keep them in step when it changes:
 * - accounts: users and sessions (ip_address, user_agent) and accounts (the provider's account id and tokens) in
 *   src/db/schema.ts; Better Auth sessions last 30 days (lib/server/auth.ts).
 * - cookies: Better Auth with cookiePrefix "ductmap" (session_token 30 days, its OAuth "state" cookie 5 minutes),
 *   app/sign-in/pending.ts, lib/server/admin.ts (BOARD_COOKIE), lib/signup.ts (DRAFT_COOKIE, 24 hours),
 *   lib/server/visitors.ts (VISITOR_COOKIE, 1 year); the theme is localStorage (lib/theme.ts).
 * - Gemini: app/admin/changelog/actions.ts draftWithAi() sends the board's name and tagline and the picked items'
 *   titles, types and descriptions. Nothing else calls Gemini yet.
 * - retention: lib/server/prune.ts (verifications, sessions, visitor codes), lib/server/outbox.ts KEEP_DAYS,
 *   lib/server/signup.ts pruneDrafts, all run by lib/server/jobs.ts under an hour apart (the cloud's cron runs every minute).
 * - uploads (lib/server/uploads.ts) are never deleted, not even with their board. TODO(uploads): a cleanup job for
 *   images nothing points at any more (deleted boards, replaced logos, expired drafts), then update this page.
 * - rate limits: lib/server/rate-limit.ts, in memory, windows of up to an hour (every number is in lib/server/limits.ts).
 * - abuse reports: lib/server/reports.ts stores the address, reason, details and an optional email in `reports` (no IP),
 *   and emails them to the operator; lib/server/prune.ts deletes them a year after they came in.
 * - logs: lib/server/mail.ts prints an email it couldn't send (sign-in links and codes included) to the server log.
 * - visitors: "Delete my data" (deleteVisitor) and "Not you?" (forgetMe) in lib/visitor-actions.ts.
 * The processors (Vercel in Stockholm, Hetzner in Helsinki for the database, Resend's EU region) are how the cloud is deployed, not in the code.
 */
const sections: LegalSection[] = [
  {
    id: "short",
    title: "The short version",
    body: (
      <ul>
        <li>We collect what the service needs to work, and nothing for advertising.</li>
        <li>No ads. We don&apos;t sell or rent your data. No tracking or analytics cookies.</li>
        <li>You can export a board at any time, and delete it.</li>
        <li>If you run Ductmap on your own server, this policy doesn&apos;t cover that copy. You run it, and we never see its data.</li>
      </ul>
    ),
  },
  {
    id: "who",
    title: "Who we are",
    body: (
      <p>
        {/* TODO(legal): add a postal address once there's a business one (a home address isn't published). */}
        Ductmap Cloud is the hosted version of Ductmap: ductmap.com, and the boards on ductmap.app or on their owners&apos; own domains. It&apos;s run by Maksym Zinko,
        who is the controller for the data this policy covers, except visitors&apos; data on a board, where the board&apos;s owner is
        the controller (see <a href="#controller">Board owners and their visitors</a>). Write to {mail} about anything in this policy.
      </p>
    ),
  },
  {
    id: "collect",
    title: "What we collect, and why",
    body: (
      <>
        <h3>Team accounts</h3>
        <p>
          Your name and email address. Each sign-in starts a session that records the IP address and browser it came from. We use this to sign you in, keep
          your account safe and email you sign-in links.
        </p>
        <p>
          If you sign in with GitHub or Google, we also store your account id there, your profile picture, and the sign-in tokens they issue. We use those only
          to sign you in.
        </p>
        <p>
          <b>Legal basis:</b> we need this to give you the service you signed up for.
        </p>
        <h3>Board content</h3>
        <p>
          Everything your team adds to a board: roadmap items, requests, replies, changelog posts, settings, and uploaded logos and images. It&apos;s yours. We
          store it to show your board and send its emails, and use it for nothing else.
        </p>
        <p>
          <b>Legal basis:</b> providing the service.
        </p>
        <h3>Visitors to a board</h3>
        <p>
          Anyone can read a board without telling us anything. We ask for an email address only when a visitor confirms a vote, posts a request or subscribes.
          Their votes, the requests they post and their email preferences are tied to that address. We use it to confirm them and to send the updates they asked
          for, like &quot;your idea shipped&quot;.
        </p>
        <p>
          <b>Legal basis:</b> we process this for the board&apos;s owner, as <a href="#controller">Board owners and their visitors</a> explains. The
          visitor asks for each email by confirming their address.
        </p>
        <h3>Payments</h3>
        <p>
          If a board moves to Pro, Stripe takes the payment, selling as Link: you give your card and billing details to Stripe at checkout, never to us. We
          give Stripe the owner&apos;s email address and the board&apos;s name, and keep the Stripe customer and subscription ids, so we know which plan a board
          is on and can refund or cancel it.
        </p>
        <p>
          <b>Legal basis:</b> providing the service, and keeping billing records as tax and accounting law requires.
        </p>
        <h3>Sign-up drafts</h3>
        <p>
          The page you build at /start before you make an account. Its text is deleted 24 hours after you start it. A logo you upload, or the icon we fetch from
          your website, is kept like any other upload, as <a href="#retention">How long we keep it</a> says.
        </p>
        <h3>IP addresses and server logs</h3>
        <p>
          To stop abuse we count requests per IP address, for things like sign-in emails and votes. Those counts live in the server&apos;s memory for up to an
          hour, or until the server restarts.
        </p>
        <p>
          Separately, our host, Vercel, keeps request logs that include IP addresses, for a limited time. If sending an email fails, our server log shows the
          address it was for, and can show the email itself, sign-in links and codes included.
        </p>
        <p>
          <b>Legal basis:</b> our legitimate interest in keeping the service safe and working.
        </p>
        <h3>Reports about a board</h3>
        <p>
          Anyone can report a board through the Report link on its page. We keep what you send: the page&apos;s address, the reason, your note, and your email
          address if you give one. We use it to look into the report, and the email only to reply to you. The board&apos;s owner isn&apos;t told who sent it.
        </p>
        <p>
          <b>Legal basis:</b> our legitimate interest in keeping the service safe, and the law where it makes us act on illegal content.
        </p>
        <h3>Email we send</h3>
        <p>
          We keep each email in an outbox so it can be retried if sending fails. 30 days after it&apos;s sent we delete its content and keep a short record of who
          was told about what, so nobody gets the same news twice.
        </p>
      </>
    ),
  },
  {
    id: "processors",
    title: "Who helps us run it",
    body: (
      <>
        <p>These companies process data for us, each only for the job listed:</p>
        <ul>
          <li>
            <b>Vercel</b> hosts the app, serves it through its network, keeps request logs, and stores uploaded images in Vercel Blob.
          </li>
          <li>
            <b>Hetzner</b> provides the server our Postgres database runs on, in Helsinki, Finland.
          </li>
          <li>
            <b>Resend</b> sends our email, from its EU region.
          </li>
          <li>
            <b>Stripe</b>, selling as Link, takes payments for Pro, handles sales tax and VAT, and sends receipts. For the payment itself Stripe is the seller,
            so its own privacy policy covers what you give it at checkout.
          </li>
          <li>
            <b>GitHub</b> and <b>Google</b>, only if you choose to sign in with them. GitHub also runs our nightly backup job, which reads the database and
            encrypts the copy before storing it in Vercel Blob.
          </li>
          <li>
            <b>ImprovMX</b> and <b>Google</b> (Gmail), for email you write to us: ImprovMX forwards it to the inbox where we read and keep it.
          </li>
          <li>
            <b>Google Gemini</b>, only when someone on a board&apos;s team presses &quot;Draft with AI&quot; in the changelog composer. Gemini then gets the
            board&apos;s name and tagline, and the titles and descriptions of the items picked for that post. That&apos;s text the team chose to include, and it
            can include wording that started as a visitor&apos;s request. No visitor names or email addresses are sent.
          </li>
        </ul>
        <p>
          Vercel, Stripe, GitHub, Google and ImprovMX can process data outside the EU, mainly in the United States. Those transfers are covered by their standard contractual
          clauses. We don&apos;t share data with anyone else, unless the law makes us.
        </p>
      </>
    ),
  },
  {
    id: "cookies",
    title: "Cookies",
    body: (
      <>
        <p>Ductmap sets a few cookies, all needed for it to work. None follow you to other sites.</p>
        <LegalTable
          caption="The cookies Ductmap sets"
          head={["Cookie", "What it does", "Lasts"]}
          rows={[
            [<code key="c">ductmap.session_token</code>, "Keeps you signed in to the admin", "30 days"],
            [<code key="c">ductmap.state</code>, "Checks that a GitHub or Google sign-in returns to the browser that started it", "5 minutes"],
            [<code key="c">ductmap.signin</code>, "Remembers which address a sign-in link went to, for the code step", "30 minutes"],
            [<code key="c">ductmap_draft</code>, "Keeps the page you're building at /start", "24 hours"],
            [<code key="c">ductmap_board</code>, "Remembers which of your boards the admin opens", "1 year"],
            [<code key="c">ductmap_visitor</code>, "On a board's address: remembers a visitor who confirmed their email, so they can vote in one tap", "1 year"],
          ]}
        />
        <p>
          On HTTPS the session cookie&apos;s name starts with <code>__Secure-</code>. Your light or dark theme choice is kept in your browser&apos;s local storage
          as <code>ductmap-theme</code>, not in a cookie, and never sent to us.
        </p>
      </>
    ),
  },
  {
    id: "email",
    title: "Email from boards",
    body: (
      <p>
        Every update email a visitor gets from a board has a one-click unsubscribe link, which mail apps also show as an Unsubscribe button. Update emails also
        link to a preferences page, where the visitor chooses which updates they get, sees what the board holds about them, and can delete it.
      </p>
    ),
  },
  {
    id: "rights",
    title: "Export, deletion and your rights",
    body: (
      <ul>
        <li>
          <b>Boards.</b> Owners and admins can export everything on a board as one JSON file from Settings → Data. The owner can delete the board there too,
          which removes its content, votes and visitors. Uploaded images aren&apos;t removed with it yet: email {mail} and we&apos;ll delete them.
        </li>
        <li>
          <b>Accounts.</b> Deleting your account isn&apos;t a button yet. Email {mail} and we&apos;ll delete it.
        </li>
        <li>
          <b>Visitors.</b> &quot;Delete my data&quot; on the preferences page removes your email address, votes and subscription. Requests you posted stay on the
          board, with your name taken off. &quot;Not you?&quot; on a board only forgets you in that browser.
        </li>
        <li>You can ask us at {mail} for a copy of what we hold about you, or to correct or delete it.</li>
        <li>
          If you think we&apos;re handling your data wrongly, you can complain to your data protection authority. We&apos;d like the chance to fix it first.
        </li>
      </ul>
    ),
  },
  {
    id: "controller",
    title: "Board owners and their visitors",
    body: (
      <p>
        For data about a board&apos;s visitors, the board&apos;s owner decides what to collect and why. They&apos;re the controller, and Ductmap processes that data
        for them, under our <Link href="/dpa">Data Processing Agreement</Link>. If you visited a board and have a question about your data, ask its owner
        first. We&apos;ll help them answer.
      </p>
    ),
  },
  {
    id: "retention",
    title: "How long we keep it",
    body: (
      <ul>
        <li>Sign-up drafts: their text, 24 hours.</li>
        <li>Team sign-in links and codes: they stop working after 10 minutes, and we delete them within the hour after that.</li>
        <li>Visitors&apos; confirmation codes: they stop working after 15 minutes, and we delete them a day after they&apos;re used or run out.</li>
        <li>Sessions: 30 days, renewed while you use Ductmap, then deleted a day after they end.</li>
        <li>The content of sent email: 30 days. The short record of who was told about what stays as long as the board does.</li>
        <li>Request counts per IP address: in memory only, until the server restarts. Each count covers at most the last hour.</li>
        <li>Reports about a board, with the reporter&apos;s email if they gave one: a year.</li>
        <li>Server logs at Vercel: a limited time, set by Vercel.</li>
        <li>Backups: a daily copy of the database on its server, kept two weeks, and a nightly encrypted copy off it, kept about 30 days, so deleted data leaves them within about a month.</li>
        <li>Uploaded images, from the admin or from /start: until you ask us to remove them. We don&apos;t delete them on our own yet.</li>
        <li>Accounts, boards and visitor data: until they&apos;re deleted.</li>
        <li>
          Billing records (a deleted board&apos;s Stripe customer id, and notes of refunds and disputes): after the board is deleted, as long as tax and
          accounting law needs them. Stripe keeps its own records.
        </li>
      </ul>
    ),
  },
  {
    id: "changes",
    title: "Changes to this policy",
    body: <p>If we change this policy in a way that matters, we&apos;ll email account holders before it takes effect, and update the date at the top.</p>,
  },
  {
    id: "contact",
    title: "Contact",
    body: (
      <p>
        Ductmap Cloud is run by Maksym Zinko. Questions, requests or complaints: {mail}. See also the <Link href="/terms">Terms of Service</Link>.
      </p>
    ),
  },
];

/** ductmap.com/privacy. Cloud only: the proxy answers it with the 404 on self-hosted instances and boards' hosts. */
export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy Policy"
      updated={{ iso: "2026-12-17", label: "17 December 2026" }}
      lede="What Ductmap Cloud collects, why, and who helps us run it. We kept it short."
      sections={sections}
    />
  );
}
