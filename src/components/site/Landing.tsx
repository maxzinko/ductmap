import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { ChangelogPost } from "@/components/changelog/ChangelogPost";
import rm from "@/components/roadmap/Roadmap.module.css";
import { PreviewViewport, type PreviewBrand } from "@/components/setup/PublicPreview";
import { buttonClass } from "@/components/ui/Button";
import { TypeChip } from "@/components/ui/Chips";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Deco } from "@/components/ui/Shapes";
import { RequestGlyph, StatusGlyph } from "@/components/ui/StatusGlyph";
import { FOUNDING, FREE_TEAMMATES, PAID, TRIAL_DAYS, money, periodPrice } from "@/lib/pricing";
import { foundingOpen } from "@/lib/server/billing";
import { homeBoardPreview } from "@/lib/server/home-board";
import { KIND_SHAPE, type ShapeName } from "@/lib/shapes";
import type { PostView, StatusKind, StatusView, Tone } from "@/lib/view";
import { Cta } from "./Cta";
import { DemoVote } from "./DemoVote";
import { GitHubMark, INSTALL_GUIDE, REPO } from "./links";
import { ownBoard } from "./own-board";
import l from "./Landing.module.css";
import { SelfHostLine } from "./Pricing";
import s from "./Site.module.css";

/**
 * The cloud's home page (prototypes/35-landing.html). The product shows up as the real pieces where that's cheap:
 * the setup preview drawing Ductmap's own live roadmap in the hero, the board's own blocks, votes and changelog card in
 * the tour (with the made-up Harbor as the example). Static: nothing here depends on the request, and the hero's board
 * is cached until it changes.
 */
export function Landing() {
  return (
    <>
      <Hero />
      <section className={`${s.wrap} ${s.sec}`} id="product" aria-labelledby="product-h">
        <div className={`${s.secH} ${s.center}`}>
          <span className={s.eyebrow}>How it works</span>
          <h2 id="product-h">From &quot;can you add…&quot; to &quot;it&apos;s live&quot;, in public</h2>
          <p>Your users see what you&apos;re building, vote on what&apos;s next, and hear when it ships. You get one tidy list of what people actually want.</p>
        </div>
        <Features />
        <Loop />
      </section>
      <SelfHost />
      <Ai />
      <Who />
      <PricingTeaser />
      <Cta title="Your users have ideas. Give them a place to put them." lede="Set up your page in a few minutes. Free in the cloud, free on your own server." />
    </>
  );
}

/* ============ hero ============ */

function Hero() {
  const { host, url } = ownBoard();
  const parts: [IconName, string][] = [
    ["view_kanban", "Roadmap"],
    ["how_to_vote", "Requests and votes"],
    ["new_releases", "Changelog"],
    ["mark_email_read", '"It shipped" emails'],
  ];
  return (
    <section className={`${s.wrap} ${l.hero}`} aria-labelledby="hero-h">
      <div className={l.heroCard} data-tone="violet" data-morph="">
        <Deco shape={["cookie12", "burst12"]} className={l.heroD1} />
        <Deco shape={["flower", "clover8"]} className={l.heroD2} />
        <div className={l.heroTxt}>
          <a className={`${l.pill} sl`} href="#self-host">
            <GitHubMark className={s.gh} />
            Open source and free to self-host
            <Icon name="arrow_forward" />
          </a>
          <h1 id="hero-h">
            Build what they vote for. <span className={l.l2}>Tell them when it ships.</span>
          </h1>
          <p className={l.lede}>
            Ductmap gives your product one friendly public page: a roadmap, feature requests with voting, and a changelog. When an idea ships, everyone who
            asked for it gets an email.
          </p>
          <ul className={l.parts} aria-label="What's on the page">
            {parts.map(([icon, label]) => (
              <li key={label} className={s.chip}>
                <Icon name={icon} fill />
                {label}
              </li>
            ))}
          </ul>
          <div className={l.heroB}>
            <Link className={buttonClass("filled", "lg")} href="/start">
              Start free
              <Icon name="arrow_forward" className={s.arrow} />
            </Link>
            <a className={buttonClass("outlined", "lg", s.onFill)} href="#self-host">
              <Icon name="dns" />
              Self-host it
            </a>
          </div>
          <p className={l.fine}>
            Free cloud plan, no card. Or run <code>docker compose up</code> on your own server.
          </p>
        </div>
        <div className={l.heroVis}>
          <div className={l.shot}>
            {/* The whole bar is one link: the address, and the label beside it (which phones hide). */}
            <a className={l.shotBar} href={url} aria-label={`Our own roadmap, ${host ?? new URL(url).host}`}>
              <span className={l.url}>
                <Icon name="lock" />
                {host ?? new URL(url).host}
              </span>
              <span className={l.live}>
                <i aria-hidden="true" />
                Our own roadmap · open it
              </span>
            </a>
            <Suspense fallback={<OwnBoardViewports brand={OWN_BOARD_LOADING} />}>
              <OwnBoard />
            </Suspense>
          </div>
        </div>
      </div>
    </section>
  );
}

/*
 * The hero's page is Ductmap's own roadmap, live: the real items, refreshed whenever the board changes
 * (homeBoardPreview). Placeholder cards while it loads, or when there's no such board (a fresh deployment).
 */
const OWN_BOARD_LOADING: PreviewBrand = {
  name: "Ductmap",
  tagline: "",
  logoUrl: null,
  sections: { roadmap: true, requests: false, changelog: false },
  items: "skeleton",
  demo: true,
};

async function OwnBoard() {
  return <OwnBoardViewports brand={(await homeBoardPreview()) ?? OWN_BOARD_LOADING} />;
}

function OwnBoardViewports({ brand }: { brand: PreviewBrand }) {
  return (
    <>
      <div className={`${l.shotVp} ${l.deskVp}`}>
        <PreviewViewport brand={brand} dev="desk" label="Ductmap's public roadmap" still />
      </div>
      <div className={`${l.shotVp} ${l.phoneVp}`}>
        <PreviewViewport brand={brand} dev="phone" label="Ductmap's public roadmap on a phone" still />
      </div>
    </>
  );
}

/* ============ feature sections ============ */

type Feature = { key: string; icon: IconName; tone: Tone; shape: [ShapeName, ShapeName]; title: string; lede: string; ticks: string[]; vis: ReactNode; label: string };

function Features() {
  const features: Feature[] = [
    {
      key: "Roadmap",
      icon: "view_kanban",
      tone: "violet",
      shape: ["sunny", "verysunny"],
      title: "A roadmap people can read in five seconds",
      lede: "Big, friendly blocks instead of a spreadsheet. Features and bugs move from left to right as you work.",
      ticks: [
        "Backlog, Planned, In progress and Shipped. Rename, recolour or hide any of them.",
        "Votes show what matters most, right on the card.",
        "Light and dark themes in your brand colour.",
      ],
      vis: <RoadmapDemo />,
      label: "Example: two blocks of a made-up product's roadmap. The votes work, and stay in this tab.",
    },
    {
      key: "Requests",
      icon: "how_to_vote",
      tone: "blue",
      shape: ["softburst", "sunny"],
      title: "Requests with votes, minus the duplicates",
      lede: "Customers suggest ideas and vote with their email. No accounts, no spam.",
      ticks: [
        "Similar ideas show up while someone types, so they vote instead of reposting.",
        "Most wanted rises to the top on its own.",
        "Accept, merge or decline from a calm inbox. Declines come with a kind reason.",
      ],
      vis: <AskDemo />,
      label: "Example: someone types a new idea and the page suggests similar ones to vote for",
    },
    {
      key: "Changelog",
      icon: "new_releases",
      tone: "green",
      shape: ["cookie12", "burst12"],
      title: "A changelog that closes the loop",
      lede: "Write what shipped in plain words. Every post links to the roadmap items it shipped.",
      // TODO(import): add "Import GitHub releases" back here once the import exists (prototype 35 lists it).
      ticks: ["Voters get an email when their idea is accepted and when it ships.", "Visitors subscribe by email or RSS.", "Let Gemini draft the post from what shipped."],
      vis: <ChangelogDemo />,
      label: "Example: a release on a made-up product's changelog",
    },
  ];
  return (
    <div className={l.feats}>
      {features.map((f) => (
        <div key={f.key} className={l.feat}>
          <div className={l.featTxt}>
            <span className={s.eyebrow}>
              <Icon name={f.icon} />
              {f.key}
            </span>
            <h3>{f.title}</h3>
            <p>{f.lede}</p>
            <ul className={s.ticks}>
              {f.ticks.map((t) => (
                <li key={t}>
                  <Icon name="check_circle" fill />
                  <span>{t}</span>
                </li>
              ))}
            </ul>
          </div>
          <figure className={l.featVis} data-tone={f.tone} data-morph="" aria-label={f.label}>
            <Deco shape={f.shape} className={l.featD1} />
            <Deco shape={["flower", "clover8"]} className={l.featD2} />
            <div className={l.featIn}>{f.vis}</div>
          </figure>
        </div>
      ))}
    </div>
  );
}

type DemoItem = { title: string; type: "feature" | "bug"; votes: number; when: string; icon: IconName };
const BLOCKS: { kind: StatusKind; label: string; tone: Tone; say: string; count: number; badge: string; items: DemoItem[] }[] = [
  {
    kind: "progress",
    label: "In progress",
    tone: "amber",
    say: "Being built right now.",
    count: 4,
    badge: "Most wanted",
    items: [
      { title: "Automatic payment reminders", type: "feature", votes: 91, when: "Dec", icon: "calendar_month" },
      { title: "Recurring invoices", type: "feature", votes: 88, when: "Nov", icon: "calendar_month" },
      { title: "Import from FreshBooks", type: "feature", votes: 57, when: "Dec", icon: "calendar_month" },
    ],
  },
  {
    kind: "done",
    label: "Shipped",
    tone: "green",
    say: "Shipped. Go try it!",
    count: 7,
    badge: "Most loved",
    items: [
      { title: "Card payments with Stripe", type: "feature", votes: 66, when: "4 Nov", icon: "check" },
      { title: "Custom branding", type: "feature", votes: 35, when: "21 Oct", icon: "check" },
      { title: "Wrong due date after editing", type: "bug", votes: 12, when: "21 Oct", icon: "check" },
    ],
  },
];

/** Two of the board's blocks (components/roadmap), with Harbor's items and working votes. */
function RoadmapDemo() {
  return (
    <div className={`${rm.panels} ${l.rmDemo}`}>
      {BLOCKS.map((b) => (
        <section key={b.kind} className={`${rm.panel} ${rm[b.kind]}`} data-tone={b.tone} data-morph="" aria-label={`${b.label}, ${b.count} items`}>
          <Deco shape={KIND_SHAPE[b.kind]} className={rm.panelDeco} />
          <div className={rm.head}>
            <div className={rm.count} aria-hidden="true">
              {b.count}
            </div>
            <p className={rm.name}>
              <StatusGlyph kind={b.kind} size={20} className={rm.glyph} />
              <span>{b.label}</span>
            </p>
            <p className={rm.say}>{b.say}</p>
          </div>
          <ul className={rm.cards}>
            {b.items.map((i, k) => (
              <li key={i.title} className={rm.card}>
                {k === 0 && (
                  <span className={rm.badge}>
                    <Icon name={b.kind === "done" ? "star" : "local_fire_department"} fill size={16} />
                    {b.badge}
                  </span>
                )}
                <p className={rm.cardTitle}>{i.title}</p>
                <div className={rm.cardFoot}>
                  <div className={rm.meta}>
                    <TypeChip type={i.type} />
                    <span>
                      <Icon name={i.icon} size={16} />
                      {i.when}
                    </span>
                  </div>
                  <DemoVote title={i.title} votes={i.votes} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** The suggest dialog as someone types: similar requests show up, so they vote instead of posting it again. */
function AskDemo() {
  const similar: { title: string; votes: number; comments: number }[] = [
    { title: "Let clients pay with Apple Pay", votes: 74, comments: 12 },
    { title: "Mobile app for sending invoices on the go", votes: 58, comments: 18 },
  ];
  return (
    <div className={l.dlg}>
      <div className={l.mHead}>
        <p className={l.mTitle}>What should we build?</p>
        <p className={l.mSub}>Short and specific wins. Others can vote on it.</p>
      </div>
      <div className={l.mBody}>
        <div className={l.field}>
          <span className={l.fieldL}>Title</span>
          pay from my phone
          <span className={l.caret} aria-hidden="true" />
        </div>
        <div className={l.similar}>
          <p className={l.similarH}>
            <Icon name="lightbulb" fill="auto" />
            Already asked? Vote instead
          </p>
          <ul className={l.sims}>
            {similar.map((r) => (
              <li key={r.title} className={l.sim} data-tone="amber">
                <span className={l.simIc}>
                  <RequestGlyph status="review" size={18} />
                </span>
                <div>
                  <div className={l.simT}>{r.title}</div>
                  <div className={l.simS}>Under review · {r.comments} comments</div>
                </div>
                <DemoVote title={r.title} votes={r.votes} />
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className={l.mFoot} aria-hidden="true">
        <span className={buttonClass("text")}>Cancel</span>
        <span className={buttonClass("filled")}>Post anyway</span>
      </div>
    </div>
  );
}

const SHIPPED: StatusView = { id: "done", kind: "done", label: "Shipped", description: "", tone: "green" };
const POST: PostView = {
  id: "harbor-2-7",
  version: "2.7",
  title: "Make invoices look like yours",
  tags: ["new", "fixed"],
  date: { iso: "2026-10-21", short: "21 Oct", long: "21 October 2026", ago: "Last month" },
  prose: [{ kind: "p", text: "Upload your logo, pick your colours and write your own footer. Invoices and emails both pick it up." }],
  notes: [
    { tag: "new", text: "Logo, colours and footer" },
    { tag: "fixed", text: "Editing an invoice reset the due date" },
  ],
  items: [
    { id: "custom-branding", title: "Custom branding", statusId: "done" },
    { id: "due-date", title: "Wrong due date after editing", statusId: "done" },
  ],
  tone: "violet",
  art: { kind: "shapes", seed: 3 },
};

/** A release card, the changelog's own component in its preview mode (nothing in it links anywhere). */
function ChangelogDemo() {
  return <ChangelogPost post={POST} statuses={[SHIPPED]} preview />;
}

/* ============ close the loop ============ */

function Loop() {
  const steps: { tone: Tone; shape: [ShapeName, ShapeName]; title: string; text: string; vis: ReactNode }[] = [
    {
      tone: "blue",
      shape: ["flower", "clover8"],
      title: "Someone asks",
      text: "A customer posts an idea on your page. No account, just an email.",
      vis: (
        <div className={l.lpCard}>
          <Icon name="lightbulb" fill />
          <span className={l.grow}>
            Let clients pay with Apple Pay<small>Nadia · just now</small>
          </span>
        </div>
      ),
    },
    {
      tone: "amber",
      shape: ["sunny", "verysunny"],
      title: "Others vote",
      text: "Similar ideas show up as people type, so they vote instead of reposting.",
      vis: (
        <div className={l.lpCard}>
          <span className={l.grow}>
            Apple Pay<small>Most wanted this month</small>
          </span>
          <DemoVote title="Let clients pay with Apple Pay" votes={73} />
        </div>
      ),
    },
    {
      tone: "green",
      shape: ["cookie12", "burst12"],
      title: "You ship it",
      text: "Move it to Shipped and post a short changelog entry that links to it.",
      vis: (
        <div className={l.lpCard}>
          <StatusGlyph kind="done" size={20} />
          <span className={l.grow}>
            Shipped in v2.9<small>Changelog post linked</small>
          </span>
        </div>
      ),
    },
    {
      tone: "violet",
      shape: ["clover4", "cookie4"],
      title: "Everyone hears",
      text: "Every voter gets an email when it ships. You did nothing extra.",
      vis: (
        <div className={l.lpCard}>
          <Icon name="mark_email_read" fill />
          <span className={l.grow}>
            You asked, we built it<small>Sent to 74 voters</small>
          </span>
        </div>
      ),
    },
  ];
  return (
    <div className={l.loop}>
      <div className={s.secH}>
        <span className={s.eyebrow}>Close the loop</span>
        <h2 id="loop-h">Nobody has to ask &quot;any news?&quot; again</h2>
        <p>Every request has a path, and the people who asked for it walk it with you.</p>
      </div>
      <ol className={l.loopGrid} aria-labelledby="loop-h">
        {steps.map((st, k) => (
          <li key={st.title} className={l.lp} data-tone={st.tone} data-morph="">
            <Deco shape={st.shape} className={l.lpD} />
            <span className={l.lpN} aria-hidden="true">
              {k + 1}
            </span>
            <h3>{st.title}</h3>
            <p>{st.text}</p>
            <div className={l.lpVis}>{st.vis}</div>
          </li>
        ))}
      </ol>
    </div>
  );
}

/* ============ open source and self-hosting ============ */

const SELF_HOST_POINTS: [IconName, string][] = [
  ["all_inclusive", "Every feature, no limits"],
  ["database", "Postgres in the box"],
  // TODO(import): "Move any time, to the cloud and back" once import exists; for now it's export only.
  ["download", "Your data, any time"],
];

/**
 * Open source and self-hosting, as one short green card: the promise on the left, three facts and the buttons on the
 * right. A side door, not the product, so it stays small; the install commands are in the guide and on GitHub.
 */
function SelfHost() {
  return (
    <section className={`${s.wrap} ${s.sec}`} id="self-host" aria-labelledby="self-host-h">
      <div className={l.band} data-tone="green" data-morph="">
        <Deco shape={["sunny", "verysunny"]} className={l.bandD} />
        <div className={l.bandL}>
          <span className={l.bandEy}>
            <GitHubMark className={s.gh} />
            Open source · AGPL-3.0
          </span>
          <h2 id="self-host-h">Yours to run. Free forever.</h2>
          <p>The same app we run in the cloud, on your own server, for your company or your community.</p>
        </div>
        <div>
          <ul className={l.bandPts}>
            {SELF_HOST_POINTS.map(([icon, title]) => (
              <li key={title}>
                <Icon name={icon} fill />
                {title}
              </li>
            ))}
          </ul>
          <div className={l.bandB}>
            <a className={buttonClass("strong")} href={INSTALL_GUIDE}>
              <Icon name="menu_book" />
              Install guide
            </a>
            <a className={buttonClass("soft")} href={REPO}>
              <GitHubMark className={s.gh} />
              GitHub
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ============ AI ============ */

function Ai() {
  // Only the changelog draft calls Gemini today (app/admin/changelog/actions.ts). Duplicates by meaning and thread
  // summaries are switches in Settings → AI with nothing behind them yet. TODO(ai): drop `soon` as each one lands.
  const cards: { tone: Tone; shape: [ShapeName, ShapeName]; title: string; text: string; vis: ReactNode; soon?: boolean }[] = [
    {
      tone: "cyan",
      shape: ["softburst", "sunny"],
      soon: true,
      title: "Spots duplicates",
      text: "Matches meaning, not only words, while visitors type a new request.",
      vis: (
        <>
          <div className={l.aiIn}>
            <Icon name="edit" />
            pay invoices from my phone
          </div>
          <div className={l.aiRow}>
            <Icon name="auto_awesome" fill />
            <span>
              Let clients pay with Apple Pay<small>Probably the same idea</small>
            </span>
            <span className={l.aiPill}>74</span>
          </div>
        </>
      ),
    },
    {
      tone: "green",
      shape: ["cookie12", "burst12"],
      title: "Drafts changelog posts",
      text: "Pick what shipped and get a friendly first draft. Edit, then post.",
      vis: (
        <>
          <span className={l.aiTag}>
            <Icon name="auto_awesome" fill />
            Draft from 2 shipped items
          </span>
          <div className={l.aiDraft}>
            <b>Pay with a tap</b>
            <p>Clients can now pay any invoice with Apple Pay, right from the email. Checkout on phones is faster too.</p>
          </div>
        </>
      ),
    },
    {
      tone: "amber",
      shape: ["clover4", "cookie4"],
      soon: true,
      title: "Sums up long threads",
      text: "Thirty comments become three lines, so you can decide in a minute.",
      vis: (
        <>
          <span className={l.aiTag}>
            <Icon name="auto_awesome" fill />
            Summary of 31 comments
          </span>
          <ul className={l.aiSum}>
            <li>Mostly agencies who bill retainers monthly</li>
            <li>Want to pause one client without touching others</li>
            <li>Two ask for custom intervals, like every 2 weeks</li>
          </ul>
        </>
      ),
    },
  ];
  return (
    <section className={`${s.wrap} ${s.sec}`} id="ai" aria-labelledby="ai-h">
      <div className={s.secH}>
        <span className={s.eyebrow}>Optional AI, by Google Gemini</span>
        <h2 id="ai-h">A little help with the boring bits</h2>
        <p>Gemini drafts your changelog posts today. Two more helpers are on the way.</p>
      </div>
      <div className={l.aiGrid}>
        {cards.map((c) => (
          <article key={c.title} className={l.aic}>
            <div className={l.aicVis} data-tone={c.tone} aria-hidden="true">
              <Deco shape={c.shape} className={l.aicD} />
              {c.vis}
            </div>
            <div className={l.aicT}>
              <h3>
                {c.title}
                {c.soon && <span className={`${s.tag} ${s.soon}`}>Soon</span>}
              </h3>
              <p>{c.text}</p>
            </div>
          </article>
        ))}
      </div>
      <p className={l.aiNote}>
        <Icon name="info" />
        <span>
          In the cloud, AI is part of Pro, and for now the changelog draft works on Free too. Self-hosters add their own Gemini API key, and its free tier is plenty for most teams. Without a key, Ductmap still spots duplicates by matching words.
        </span>
      </p>
    </section>
  );
}

/* ============ who it's for ============ */

function Who() {
  const who: { tone: Tone; shape: [ShapeName, ShapeName]; icon: IconName; title: string; text: string; tag?: string }[] = [
    {
      tone: "violet",
      shape: ["clover4", "cookie4"],
      icon: "rocket_launch",
      title: "Small SaaS teams",
      text: 'Stop answering "is this on the roadmap?" in support. Send a link instead, and let the whole team in with no per-seat fees.',
      tag: "Most teams",
    },
    {
      tone: "amber",
      shape: ["sunny", "verysunny"],
      icon: "emoji_people",
      title: "Indie makers",
      text: "Free plan, set up in a few minutes. Your users feel heard, and you know what to build next.",
    },
    {
      tone: "green",
      shape: ["cookie12", "burst12"],
      icon: "code",
      title: "Open-source projects",
      text: "Self-host it next to your docs and let your community vote on what comes next.",
    },
  ];
  return (
    <section className={`${s.wrap} ${s.sec}`} aria-labelledby="who-h">
      <div className={s.secH}>
        <span className={s.eyebrow}>Who it&apos;s for</span>
        <h2 id="who-h">Made for small teams who talk to their users</h2>
      </div>
      <div className={l.whoGrid}>
        {who.map((w) => (
          <article key={w.title} className={l.who} data-tone={w.tone} data-morph="">
            <Deco shape={w.shape} className={l.whoD} />
            <span className={l.whoIc}>
              <Icon name={w.icon} fill />
            </span>
            {w.tag && <span className={`${s.tag} ${l.whoTag}`}>{w.tag}</span>}
            <h3>{w.title}</h3>
            <p>{w.text}</p>
          </article>
        ))}
      </div>
    </section>
  );
}

/* ============ pricing teaser ============ */

function PricingTeaser() {
  const founding = foundingOpen();
  const pro = founding ? FOUNDING : PAID;
  return (
    <section className={`${s.wrap} ${s.sec}`} aria-labelledby="pt-h">
      <div className={s.secH}>
        <span className={s.eyebrow}>Pricing</span>
        <h2 id="pt-h">Free to start. One flat price after.</h2>
        <p>Pay for features, never for headcount. Every new cloud board starts with {TRIAL_DAYS} days of Pro, free, no card needed.</p>
      </div>
      <div className={l.pt}>
        <article className={l.ptC}>
          <h3>Free</h3>
          <div className={l.ptP}>
            <b>$0</b>
            <span>we host it, no card</span>
          </div>
          <p>yourname.ductmap.app, up to {FREE_TEAMMATES} teammates, a small &quot;Made with Ductmap&quot; badge.</p>
        </article>
        <article className={l.ptC} data-tone="violet" data-morph="">
          <Deco shape={["cookie12", "burst12"]} className={l.ptD} />
          <h3>Pro</h3>
          {/* What a new subscriber pays now: the founding price while it's offered, the regular one under it. */}
          <div className={l.ptP}>
            <b>{money(pro.monthly)}</b>
            <span>a month, or {money(pro.yearly)} a year</span>
          </div>
          {/* The widget and integrations (v0.3) aren't built yet (PRODUCT.md), so they're "being built" rather than listed. */}
          <p>Your own domain, no badge, the whole team and AI. The widget and integrations are being built.</p>
          {founding && (
            <div className={l.ptFound}>
              <Icon name="star" fill />
              <span>
                <b>Founding price, locked in for life</b>, for teams who join early. The regular price is {periodPrice(PAID, "monthly")} or{" "}
                {periodPrice(PAID, "yearly")}.
              </span>
            </div>
          )}
        </article>
      </div>
      <SelfHostLine />
      <div className={l.ptFoot}>
        <span className={`${s.chip} ${l.noSeat}`}>
          <Icon name="groups" fill />
          No per-seat pricing, ever
        </span>
        <Link className={buttonClass("tonal")} href="/pricing">
          Compare plans
          <Icon name="arrow_forward" className={s.arrow} />
        </Link>
      </div>
    </section>
  );
}
