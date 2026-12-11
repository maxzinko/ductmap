import Link from "next/link";
import type { ReactNode } from "react";
import { buttonClass } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Deco } from "@/components/ui/Shapes";
import { FOUNDING, FREE_TEAMMATES, PAID, TRIAL_DAYS, money, periodPrice } from "@/lib/pricing";
import { foundingOpen } from "@/lib/server/billing";
import { shapePath } from "@/lib/shapes";
import { BillingProvider, BillingToggle, ProPrice, TableProPrice } from "./Billing";
import { Cta } from "./Cta";
import { CONTACT_EMAIL, GitHubMark, INSTALL_GUIDE, REPO } from "./links";
import p from "./Pricing.module.css";
import s from "./Site.module.css";

/*
 * The cloud's pricing page (prototypes/36-pricing.html), with billing on (lib/server/billing.ts). It compares the two
 * cloud plans, Free and Pro; self-hosting is one line under their cards, pointing to the install guide and
 * GitHub. Every plan's button starts sign-up (/start): a new board gets TRIAL_DAYS of Pro, no card, and upgrading is
 * in Settings → Plan & billing, which is where checkout is. Pro's price is what a new subscriber pays now: the founding
 * price while FOUNDING_PRICE=on (`foundingOpen`, read when the page is built). The banner explains it; the Pro card
 * strikes the regular price through, the comparison table shows the price only (Billing.tsx).
 * Features that aren't built carry a "Soon" tag.
 */

const Soon = () => <span className={`${s.tag} ${s.soon} ${p.soonTag}`}>Soon</span>;

export function Pricing() {
  const founding = foundingOpen();
  return (
    <BillingProvider>
      <div className={`${s.wrap} ${p.page}`}>
        <Hero founding={founding} />
        <Plans founding={founding} />
        <Compare founding={founding} />
        <Faq founding={founding} />
      </div>
      <Cta
        title="Start free. Upgrade when it's worth it."
        lede={`Your page is live in a few minutes, with ${TRIAL_DAYS} days of Pro free. No card needed.`}
      />
    </BillingProvider>
  );
}

function Hero({ founding }: { founding: boolean }) {
  return (
    <section className={p.ph} aria-labelledby="pricing-h">
      <span className={s.eyebrow}>Pricing</span>
      <h1 id="pricing-h">Simple pricing. No per-seat fees, ever.</h1>
      <p className={p.lede}>
        Free on your own server. Free in our cloud. One flat price when you want your own domain and the extras.
      </p>
      <p className={p.trialNote}>
        <Icon name="info" />
        <span>Every new cloud board starts with {TRIAL_DAYS} days of Pro, free, no card needed. After that, stay on Free or upgrade.</span>
      </p>
      <div className={p.tog}>
        <BillingToggle founding={founding} />
      </div>
      {/* The banner's words are the approved ones (prototype 36). Checkout (Settings → Plan & billing) charges the
          founding price while it's offered; the button starts sign-up like every other. */}
      {founding && (
        <div className={p.fb} data-tone="pink" data-morph="" role="note" aria-labelledby="fb-h">
          <Deco shape={["flower", "clover8"]} className={p.fbD} />
          <span className={p.fbIc} aria-hidden="true">
            <svg viewBox="0 0 100 100">
              <path d={shapePath("cookie12")} />
            </svg>
            <Icon name="star" fill />
          </span>
          <div>
            <h2 id="fb-h">
              Founding price: {periodPrice(FOUNDING, "monthly")} or {periodPrice(FOUNDING, "yearly")}, locked in for life
            </h2>
            <p>For teams who join while Ductmap is new. Your price stays the same for as long as you stay, whatever happens to the regular price.</p>
          </div>
          <Link className={buttonClass("strong")} href="/start">
            Start free
            <Icon name="arrow_forward" className={s.arrow} />
          </Link>
        </div>
      )}
    </section>
  );
}

const Tick = ({ children, lead }: { children: ReactNode; lead?: boolean }) =>
  lead ? (
    <li className={`${s.lead} ${p.lead}`}>{children}</li>
  ) : (
    <li>
      <Icon name="check_circle" fill />
      <span>{children}</span>
    </li>
  );

function Plans({ founding }: { founding: boolean }) {
  return (
    <section className={p.plansS} aria-label="Plans">
      <div className={p.plans}>
        <article className={`${p.plan} ${p.free}`} data-tone="blue" aria-labelledby="plan-free">
          <div className={p.planTop}>
            <span className={p.planIc}>
              <Icon name="cloud" fill />
            </span>
          </div>
          <h2 id="plan-free">Free</h2>
          <p className={p.say}>We run it for you. Great for side projects and getting started.</p>
          <div className={p.price}>
            <b>$0</b>
            <span className={p.per}>no card, no time limit</span>
          </div>
          <p className={p.priceSub}>Where your board stays after the trial, unless you upgrade.</p>
          <div className={p.ctaRow}>
            <Link className={buttonClass("tonal")} href="/start">
              Start free
            </Link>
            <small>Live in a few minutes</small>
          </div>
          <ul className={`${s.ticks} ${p.ticks}`}>
            <Tick>Roadmap, requests and changelog</Tick>
            <Tick>Votes and &quot;it shipped&quot; emails</Tick>
            <Tick>
              <b>yourname</b>.ductmap.app with HTTPS
            </Tick>
            <Tick>Up to {FREE_TEAMMATES} teammates</Tick>
            <Tick>A small &quot;Made with Ductmap&quot; badge</Tick>
          </ul>
          <p className={p.planNote}>
            <Icon name="info" />
            <span>
              AI, the widget and integrations are part of Pro. For now, the AI changelog draft works on Free too. Upgrading keeps your page and link
              the same.
            </span>
          </p>
        </article>

        <article className={`${p.plan} ${p.paid}`} data-tone="violet" data-morph="" aria-labelledby="plan-paid">
          <Deco shape={["cookie12", "burst12"]} className={p.planD} />
          <div className={p.planTop}>
            <span className={p.planIc}>
              <Icon name="rocket_launch" fill />
            </span>
            <span className={`${s.tag} ${p.planTag}`}>{TRIAL_DAYS} days free</span>
          </div>
          <h2 id="plan-paid">Pro</h2>
          <p className={p.say}>Your domain, your brand, your whole team, and the extras.</p>
          <ProPrice founding={founding} />
          <div className={p.ctaRow}>
            <Link className={buttonClass("filled")} href="/start">
              Start free trial
            </Link>
            <small>{TRIAL_DAYS} days free, no card needed</small>
          </div>
          <ul className={`${s.ticks} ${p.ticks}`}>
            <Tick lead>Everything in Free, plus:</Tick>
            <Tick>Your own domain, like roadmap.yourapp.com, with HTTPS</Tick>
            <Tick>No badge</Tick>
            <Tick>Unlimited teammates, same price</Tick>
            <Tick>
              Embed widget and &quot;What&apos;s new&quot; popover
              <Soon />
            </Tick>
            <Tick>
              GitHub, Linear, Slack, Discord, webhooks
              <Soon />
            </Tick>
            {/* TODO(ai): only the changelog draft uses Gemini so far; the other two are "Soon" until they're built. */}
            <Tick>AI changelog drafts by Gemini</Tick>
            <Tick>
              AI duplicate spotting and thread summaries
              <Soon />
            </Tick>
          </ul>
        </article>
      </div>

      <SelfHostLine id="self-hosted" />
      <Perks />
    </section>
  );
}

/**
 * Self-hosting, as one light line under the cloud plans rather than a plan of its own: the same app, free, with every
 * feature. The install commands are in the guide and on GitHub.
 */
export function SelfHostLine({ id }: { id?: string }) {
  return (
    <div className={p.selfLine} id={id} data-tone="green">
      <span className={p.selfIc} aria-hidden="true">
        <Icon name="dns" fill />
      </span>
      <p>
        <b>Or self-host it, free.</b> The same open-source app on your own server, with every feature and no limits.
      </p>
      <div className={p.selfLinks}>
        <a className={buttonClass("text", "sm")} href={INSTALL_GUIDE}>
          Install guide
          <Icon name="arrow_forward" className={s.arrow} />
        </a>
        <a className={buttonClass("text", "sm")} href={REPO}>
          <GitHubMark className={s.gh} />
          GitHub
        </a>
      </div>
    </div>
  );
}

function Perks() {
  return (
    <div className={p.perks}>
      <article className={p.perk} data-tone="violet" data-morph="">
        <Deco shape={["clover4", "cookie4"]} className={p.perkD} />
        <h2>No per-seat pricing, ever</h2>
        <p>Invite support, sales and the intern. Pro is one flat price whether you&apos;re 3 people or 30. We charge for features, never for headcount.</p>
        <div className={p.faces} aria-hidden="true">
          {["MZ", "AK", "JL", "SO", "PR", "TW", "EB"].map((f) => (
            <span key={f}>{f}</span>
          ))}
          <span className={p.more}>+ everyone, $0 each</span>
        </div>
      </article>
      <article className={p.perk} data-tone="amber" data-morph="">
        <Deco shape={["sunny", "verysunny"]} className={p.perkD} />
        <h2>Try Pro free for {TRIAL_DAYS} days</h2>
        <p>
          Every new board starts on Pro, no card needed. We email you three days before the trial ends. If you don&apos;t upgrade, the board moves to Free
          and nothing is deleted.
        </p>
        <p className={p.pay}>
          <Icon name="receipt_long" />
          <span>Stripe sells Pro for us under its Link name. It takes the payment, adds any sales tax or VAT, and sends your receipts.</span>
        </p>
      </article>
    </div>
  );
}

/* ============ comparison ============ */

type Cell = ReactNode;
const Y: Cell = (
  <>
    <Icon name="check" className={p.y} />
    <span className="sr">Included</span>
  </>
);
const N: Cell = (
  <>
    <Icon name="remove" className={p.n} />
    <span className="sr">Not included</span>
  </>
);
const YSoon: Cell = (
  <>
    {Y}
    <Soon />
  </>
);
const v = (t: ReactNode): Cell => <span className={p.v}>{t}</span>;
const zero: Cell = <span className={p.zero}>$0</span>;

/** Free against Pro. Every cell is one line (round 16 of the prototype): nuances live in the notes under the table or in the FAQ. */
const ROWS: [group: string, rows: [label: ReactNode, free: Cell, pro: Cell][]][] = [
  [
    "Your public page",
    [
      ["Statuses you can rename, recolour or hide", Y, Y],
      ["Feature requests and voting", Y, Y],
      ["Duplicate suggestions while typing", Y, Y],
      ["Changelog with email and RSS", Y, Y],
      ["Your logo and colour, light and dark", Y, Y],
    ],
  ],
  [
    "Close the loop",
    [
      ["Emails when an idea is accepted or ships", Y, Y],
      ["Changelog digest for subscribers", Y, Y],
    ],
  ],
  [
    "Where it lives",
    [
      [
        "Address",
        v(
          <>
            name.<wbr />
            ductmap.app
          </>,
        ),
        v(
          <>
            Your domain or name.<wbr />
            ductmap.app
          </>,
        ),
      ],
      ["HTTPS", Y, Y],
      ['"Made with Ductmap" badge', v("Shown"), v("Your call")],
    ],
  ],
  [
    "Team",
    [
      ["Teammates", v(`Up to ${FREE_TEAMMATES}`), v("Unlimited")],
      ["Cost per extra teammate", zero, zero],
      ["Roles: owner, admin, editor", Y, Y],
    ],
  ],
  [
    "Grow",
    [
      // Not built yet (v0.3).
      ['Widget and "What\'s new" popover', N, YSoon],
      ["Integrations", N, YSoon],
      ["Imports", YSoon, YSoon],
    ],
  ],
  [
    "AI by Gemini (optional)",
    [
      // TODO(ai): Y for Pro on these two once they're built (only the changelog draft is, today).
      ["Smarter duplicate spotting", N, YSoon],
      // The draft isn't limited by plan yet, so Free boards have it too. TODO(billing): N for Free once it's Pro only.
      ["Changelog drafts from shipped items", v("For now"), Y],
      ["Summaries of long request threads", N, YSoon],
    ],
  ],
  [
    "Data and support",
    [
      ["Export everything, any time", Y, Y],
      ["Import a Ductmap export", YSoon, YSoon],
      // TODO(launch): prototype 36 says "Daily, automatic". Say so once the cloud's backup schedule is set up.
      ["Backups and updates", v("Done for you"), v("Done for you")],
      ["Support", v("Email"), v("Email, first in line")],
    ],
  ],
];

function Compare({ founding }: { founding: boolean }) {
  return (
    <section className={s.sec} id="compare" aria-labelledby="compare-h">
      <div className={s.secH}>
        <span className={s.eyebrow}>Compare</span>
        <h2 id="compare-h">Every feature, side by side</h2>
        <p>Both cloud plans run the same open-source app, and we run it for you. The difference is what&apos;s switched on.</p>
      </div>
      <div className={p.cmpWrap}>
        <table className={p.cmp}>
          <caption className="sr">Free and Pro, feature by feature</caption>
          <colgroup>
            <col className={p.c0} />
            <col className={p.c1} />
            <col className={p.c2} />
          </colgroup>
          <thead>
            <tr>
              <th scope="col" className={p.phCol}>
                <div className={p.ttl}>
                  Compare plans<small>Same app, same data model</small>
                </div>
              </th>
              <th scope="col" data-tone="blue">
                <div className={p.pn}>
                  <i className={p.dot} />
                  Free
                </div>
                <div className={p.pp}>$0</div>
                <div className={p.hb}>
                  <Link className={buttonClass("tonal", "sm")} href="/start">
                    Start free
                  </Link>
                </div>
              </th>
              <th scope="col" data-tone="violet">
                <div className={p.pn}>
                  <i className={p.dot} />
                  Pro
                </div>
                <TableProPrice founding={founding} />
                <div className={p.hb}>
                  <Link className={buttonClass("filled", "sm")} href="/start">
                    Start free trial
                  </Link>
                </div>
              </th>
            </tr>
          </thead>
          {ROWS.map(([group, rows], gi) => (
            <tbody key={group}>
              <tr>
                <th scope="colgroup" colSpan={3} id={`cmp-g${gi}`}>
                  {group}
                </th>
              </tr>
              {rows.map(([label, free, pro], k) => (
                <tr key={k} className={[p.r, k === 0 && p.first, k === rows.length - 1 && p.last].filter(Boolean).join(" ")}>
                  <th scope="row">{label}</th>
                  <td>{free}</td>
                  <td className={p.paidCol}>{pro}</td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
      {/* TODO(launch): link "Soon" to Ductmap's own public roadmap once it's up (prototype 36 does). */}
      <p className={p.cmpNote}>
        <Icon name="schedule" />
        <span>&quot;Soon&quot; features are being built now.</span>
      </p>
      <p className={p.cmpNote}>
        <Icon name="info" />
        <span>Integrations means GitHub, Linear, Slack, Discord and webhooks. Imports take CSV files, GitHub issues and Canny exports.</span>
      </p>
    </section>
  );
}

/* ============ FAQ ============ */

const mail = <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;

const faq = (founding: boolean): [question: string, answer: ReactNode][] => [
  [
    "What's the difference between self-hosting and the cloud?",
    <p key="a">
      It&apos;s the same open-source app. <b>Self-hosted</b> runs on your server with every feature and no limits, for free. You look after updates, backups, an
      email server and, if you want AI, your own Gemini key. <b>Cloud</b> is us running it for you: HTTPS, backups, updates and email sending are handled, and
      you can be live in a few minutes.
    </p>,
  ],
  [
    "Is Ductmap Cloud free?",
    <p key="a">
      Yes, on the Free plan, with no time limit and no card. Pro is {money((founding ? FOUNDING : PAID).monthly)} a month or {money((founding ? FOUNDING : PAID).yearly)} a
      year{founding ? " at the founding price" : ""}, for the whole team. Every new
      board starts with {TRIAL_DAYS} days of Pro, free, so you can try it before you choose.
    </p>,
  ],
  [
    "What happens when my trial ends?",
    <p key="a">
      Nothing is charged, since there&apos;s no card to charge. We email you three days before. If you don&apos;t upgrade, the board moves to Free and keeps
      its page, link, requests, votes and posts. The &quot;Made with Ductmap&quot; badge comes back, and if you connected your own domain, the page moves back to
      its free link.
    </p>,
  ],
  [
    "Can I move from self-hosted to the cloud, and back?",
    // TODO(import): "Yes, both ways" once import exists (Settings → Data says "Coming later").
    <p key="a">
      Soon, both ways. Today you can export everything as one file from Settings → Data: items, requests, votes, voters, changelog posts, team and settings.
      Importing that file on the other side is the part we&apos;re still building.
    </p>,
  ],
  [
    "What counts as a teammate?",
    <>
      <p>Anyone who can sign in to your admin: owners, admins and editors. Visitors who vote, comment or subscribe never count, however many there are.</p>
      <p>
        The Free plan fits {FREE_TEAMMATES} people, open invites included. A team that grew bigger during a trial keeps everyone; adding someone new then
        takes Pro, where the team is unlimited at the same price.
      </p>
    </>,
  ],
  ...(founding
    ? ([
        [
          "Is the founding price really for life?",
          <p key="a">
            Yes. Teams who subscribe at the founding price, {money(FOUNDING.monthly)} a month or {money(FOUNDING.yearly)} a year, keep it for as long as
            their subscription stays active, even if the regular price goes up.
          </p>,
        ],
      ] satisfies [string, ReactNode][])
    : []),
  [
    "How does billing work?",
    <p key="a">
      Pro is a monthly or yearly subscription, in US dollars, before tax. Stripe sells it for us, under its Link name, and sends your receipts. Cancel any
      time in Settings → Plan &amp; billing, and Pro stays until the end of the period you paid for. If you ask within 14 days of a payment, you get it back
      in full.
    </p>,
  ],
  [
    "What licence is Ductmap under?",
    <p key="a">
      <b>AGPL-3.0.</b> You can use, change and self-host Ductmap for free, including for a commercial product. If you change Ductmap itself and offer it to other
      people as a service, you share those changes under the same licence.
    </p>,
  ],
  [
    "Do you have discounts for open-source projects?",
    <p key="a">
      Self-hosting is free forever, and many projects run it next to their docs. If you&apos;d rather we host it, ask us at {mail}. We like helping open-source
      projects and will see what we can do.
    </p>,
  ],
];

function Faq({ founding }: { founding: boolean }) {
  return (
    <section className={s.sec} id="faq" aria-labelledby="faq-h">
      <div className={p.faqGrid}>
        <div className={s.secH}>
          <span className={s.eyebrow}>FAQ</span>
          <h2 id="faq-h">Questions, answered</h2>
          <p>Something missing? Write to us. A human who builds Ductmap will answer.</p>
          <a className={buttonClass("tonal", "md", p.faqAsk)} href={`mailto:${CONTACT_EMAIL}`}>
            <Icon name="mail" />
            {CONTACT_EMAIL}
          </a>
        </div>
        <div className={p.faq}>
          {faq(founding).map(([q, a], k) => (
            <details key={q} open={k === 0}>
              <summary className="sl">
                {q}
                <Icon name="expand_more" />
              </summary>
              <div className={p.a}>{a}</div>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
