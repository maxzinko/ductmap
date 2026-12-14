"use client";

import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { DEFAULT_STATUSES } from "@/db/defaults";
import type { ShapeName } from "@/lib/shapes";
import { KIND_SAY, type RequestStatus, type Section, type StatusKind, type Tone } from "@/lib/view";
import { DuctMark } from "../brand/DuctMark";
import { Logo } from "../board/Logo";
import { Icon, type IconName } from "../ui/Icon";
import { PieceLayers, segmentedStyles as sg } from "../ui/Segmented";
import { Deco, ShapeArt } from "../ui/Shapes";
import { RequestGlyph, StatusGlyph } from "../ui/StatusGlyph";
import s from "./Preview.module.css";

/**
 * The live preview of the public page on the product step and Done (prototypes/39, after 31): a light mock of the
 * Blocks layout with sample content, at desktop or phone size, zoomed to fit its pane. It wears the owner's name,
 * logo and colour (the `[data-bs]` scope); until the product has a name it wears Ductmap's.
 */

export type PreviewBrand = {
  name: string;
  tagline: string;
  logoUrl: string | null;
  sections: Record<Section, boolean>;
  /** The board's own statuses (Settings); the defaults when left out. Hidden ones aren't shown. */
  statuses?: PreviewStatus[];
  showBugs?: boolean;
  showVotes?: boolean;
  /**
   * The roadmap's items: the generic samples when left out, the owner's own (sign-up's items step), or "skeleton"
   * for placeholder cards before there are any.
   */
  items?: PreviewItem[] | "skeleton";
  /** The requests view's list: the generic samples when left out (the home page passes its board's own). */
  requests?: PreviewRequest[];
  /** The changelog's posts, newest first: the generic samples when left out. */
  posts?: PreviewPost[];
  /** New requests wait for approval (the requests view says so). */
  approve?: boolean;
  /**
   * An example page rather than the owner's own (the cloud's home page): no "Sample" chips and no hints about what
   * will show up later.
   */
  demo?: boolean;
};

export type PreviewItem = { title: string; type: "feature" | "bug"; kind: StatusKind; votes: number; sample: boolean };

export type PreviewRequest = { title: string; body: string; votes: number; status: RequestStatus; who: string; when: string; comments?: number };

export type PreviewPost = { date: string; short: string; title: string; tags: string[]; body: string };

export type PreviewStatus = { kind: StatusKind; label: string; description: string; color: Tone; hidden?: boolean };

const SECTIONS: { id: Section; icon: IconName; label: string }[] = [
  { id: "roadmap", icon: "view_kanban", label: "Roadmap" },
  { id: "requests", icon: "lightbulb", label: "Requests" },
  { id: "changelog", icon: "new_releases", label: "Changelog" },
];

const KIND_SHAPE: Record<string, [ShapeName, ShapeName]> = {
  backlog: ["flower", "clover8"],
  planned: ["clover4", "cookie4"],
  progress: ["sunny", "verysunny"],
  done: ["cookie12", "burst12"],
};

// Sample content, the same for every product (prototype 31's generic set).
const SAMPLES: [title: string, type: "feature" | "bug", kind: StatusKind, votes: number][] = [
  ["Dark mode", "feature", "progress", 42],
  ["Slack notifications", "feature", "progress", 31],
  ["Search is slow on big accounts", "bug", "progress", 9],
  ["Export to CSV", "feature", "planned", 27],
  ["Two-factor sign in", "feature", "planned", 19],
  ["Zapier integration", "feature", "planned", 16],
  ["Public API", "feature", "backlog", 36],
  ["Custom fields", "feature", "backlog", 14],
  ["Shared views", "feature", "backlog", 8],
  ["New onboarding checklist", "feature", "done", 25],
  ["Emails landing in spam", "bug", "done", 6],
];
const REQ: Record<RequestStatus, [label: string, tone: Tone, say: string]> = {
  open: ["Open", "blue", "Collecting votes. More votes, sooner look."],
  review: ["Under review", "amber", "The team is sizing it up."],
  accepted: ["Accepted", "green", "It’s on the roadmap."],
  declined: ["Not for now", "gray", "Not a fit today, with a reason."],
};
const REQS: PreviewRequest[] = [
  { title: "Dark mode for the dashboard", body: "The white screen is harsh when we work late.", votes: 24, status: "review", who: "Sam O.", when: "3 days ago", comments: 6 },
  { title: "Export reports to CSV", body: "Our finance team lives in spreadsheets.", votes: 17, status: "open", who: "Priya K.", when: "last week", comments: 3 },
  { title: "Slack notifications", body: "Tell us in Slack when something we follow ships.", votes: 11, status: "accepted", who: "Leon M.", when: "2 weeks ago", comments: 2 },
];
const TAG: Record<string, [string, Tone]> = { new: ["New", "green"], improved: ["Improved", "blue"], fixed: ["Fixed", "orange"] };
const REL_TONES: Tone[] = ["blue", "orange", "pink", "cyan", "violet", "green"];
const POSTS: PreviewPost[] = [
  { date: "30 October 2026", short: "30 Oct", title: "Dark mode, everywhere", tags: ["new", "improved"], body: "Switch themes from the menu. It follows your system setting by default, and your choice is remembered." },
  { date: "12 October 2026", short: "12 Oct", title: "Faster search, fewer surprises", tags: ["improved", "fixed"], body: "Results now appear as you type. Fixed a crash when pasting very long text." },
  { date: "24 September 2026", short: "24 Sep", title: "Export to CSV", tags: ["new"], body: "Export any list to CSV, with the columns you see." },
];
const ITEMS: PreviewItem[] = SAMPLES.map(([title, type, kind, votes]) => ({ title, type, kind, votes, sample: true }));
const TONES = DEFAULT_STATUSES.map((st) => st.color as Tone);
const statusesOf = (brand: PreviewBrand): PreviewStatus[] => brand.statuses ?? DEFAULT_STATUSES.map((st) => ({ ...st, color: st.color as Tone }));

function Top({ brand, dev, tab, onTab }: { brand: PreviewBrand; dev: Dev; tab: Section; onTab: (t: Section) => void }) {
  const name = brand.name.trim();
  const shown = SECTIONS.filter((x) => brand.sections[x.id]);
  const lone = shown.length < 2;
  return (
    <div className={s.top}>
      <span className={s.brand} aria-hidden="true">
        {name ? (
          <>
            {brand.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img className={s.logoImg} src={brand.logoUrl} alt="" />
            ) : (
              <Logo tones={brand.statuses ? brand.statuses.map((x) => x.color) : TONES} />
            )}
            <span className={s.brandN}>{name}</span>
          </>
        ) : (
          <>
            <DuctMark size={dev === "phone" ? 28 : 32} />
            <span className={s.brandN}>Ductmap</span>
          </>
        )}
        <span className={s.brandS}>Product map</span>
      </span>
      {lone ? (
        // A lone tab switches nothing: drawn as a label, not a button.
        <span className={s.tabs}>
          {shown.map((x) => (
            <span key={x.id} className={`${s.tab} ${s.on} ${s.lone}`}>
              <Icon name={x.icon} fill="auto" />
              <span>{x.label}</span>
            </span>
          ))}
        </span>
      ) : (
        <span className={s.tabs} role="group" aria-label={brand.demo ? `${name || "Ductmap"}'s page sections` : "Preview a section of your page"}>
          {shown.map((x) => (
            <button key={x.id} type="button" className={`${s.tab} ${tab === x.id ? s.on : ""}`} aria-pressed={tab === x.id} onClick={() => onTab(x.id)}>
              <Icon name={x.icon} fill="auto" />
              <span>{x.label}</span>
            </button>
          ))}
        </span>
      )}
      <span className={s.acts} aria-hidden="true">
        <span className={s.iconSlot}>
          <Icon name="dark_mode" />
        </span>
        {brand.sections.requests && (
          <span className={s.btn}>
            <Icon name="add" />
            Suggest a feature
          </span>
        )}
      </span>
    </div>
  );
}

function Roadmap({ brand, dev }: { brand: PreviewBrand; dev: Dev }) {
  const limit = dev === "phone" ? 3 : 4;
  const tag = brand.tagline.trim();
  return (
    <>
      <div className={s.hero}>
        <div>
          {brand.name.trim() ? (
            // An empty line keeps the forms' preview from jumping while the tagline is typed; a demo has none to type.
            (tag || !brand.demo) && <p className={s.tag}>{tag || " "}</p>
          ) : (
            <p className={s.heroDm}>
              <Icon name="edit" />
              Name your product and this page becomes yours
            </p>
          )}
          <Hd level={1} demo={brand.demo}>
            What we’re making
          </Hd>
          <p className={s.lede}>Ideas on the left, shipped on the right. Vote for what you want next.</p>
        </div>
        <span className={s.seg}>
          <span className={s.on}>All</span>
          <span>Features</span>
          <span>Bugs</span>
        </span>
      </div>
      <div className={s.panels}>
        {statusesOf(brand).filter((st) => !st.hidden).map((st) => {
          const skeleton = brand.items === "skeleton";
          const list = Array.isArray(brand.items) ? brand.items : ITEMS;
          const col = skeleton ? [] : list.filter((i) => i.kind === st.kind && (brand.showBugs !== false || i.type !== "bug")).sort((a, b) => b.votes - a.votes);
          return (
            <section key={st.kind} className={s.panel} data-tone={st.color}>
              <Deco shape={KIND_SHAPE[st.kind]} className={s.panelDeco} />
              <header className={s.panelHead}>
                <div className={s.panelN}>{skeleton ? <span className={s.skN} /> : col.length}</div>
                <Hd level={2} demo={brand.demo} className={s.panelName}>
                  <StatusGlyph kind={st.kind} size={20} />
                  <span>{st.label}</span>
                </Hd>
                <p className={s.panelSay}>{st.description || KIND_SAY[st.kind]}</p>
              </header>
              {skeleton ? (
                <ul className={s.cards}>
                  {[78, 64, 70].map((w) => (
                    <li key={w} className={`${s.card} ${s.sk}`}>
                      <i style={{ width: `${w}%` }} />
                      <i />
                    </li>
                  ))}
                </ul>
              ) : !col.length ? (
                <p className={s.empty}>Nothing here yet</p>
              ) : (
                <ul className={s.cards}>
                  {col.slice(0, limit).map((i, k) => (
                    <li key={`${i.title}-${k}`} className={s.card}>
                      {k === 0 && col.length > 1 && col[0].votes > 0 && (
                        <span className={s.badge}>
                          <Icon name={st.kind === "done" ? "star" : "local_fire_department"} fill />
                          {st.kind === "done" ? "Most loved" : "Most wanted"}
                        </span>
                      )}
                      <Hd level={3} demo={brand.demo} className={s.cardT}>
                        {i.title}
                      </Hd>
                      <div className={s.cardFoot}>
                        <div className={s.meta}>
                          {i.type === "bug" ? (
                            <span className={`${s.tchip} ${s.bug}`}>
                              <Icon name="bug_report" fill />
                              Bug
                            </span>
                          ) : (
                            <span className={s.tchip}>
                              <Icon name="auto_awesome" />
                              Feature
                            </span>
                          )}
                          {i.sample && <span className={`${s.tchip} ${s.sample}`}>Sample</span>}
                        </div>
                        <span className={s.vote}>
                          <Icon name="shift" />
                          {brand.showVotes !== false && <span>{i.votes}</span>}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {col.length > limit && (
                <div className={s.panelFoot}>
                  <span className={s.more}>
                    + {col.length - limit} {st.kind === "done" ? "older" : "more"}
                  </span>
                </div>
              )}
            </section>
          );
        })}
      </div>
    </>
  );
}

function Requests({ list = REQS, approve, showVotes = true, demo }: { list?: PreviewRequest[]; approve?: boolean; showVotes?: boolean; demo?: boolean }) {
  return (
    <>
      <div className={s.reqHero} data-tone="violet">
        <div>
          <Hd level={1} demo={demo}>
            Got an idea?
          </Hd>
          <p>Post it, vote on others, watch it climb. {approve ? "New ideas appear here once the team has had a look." : "We read every single one."}</p>
          <span className={`${s.btn} ${s.btnStrong}`}>
            <Icon name="add" />
            Suggest a feature
          </span>
        </div>
        <ShapeArt variant={1} className={s.reqArt} />
      </div>
      <div className={s.grid}>
        <div>
          {!demo && (
            <p className={s.hint}>
              <Icon name="lightbulb" fill />
              <span>
                <b>Ideas from your users show up here.</b> The samples go away when the first real one arrives.
              </span>
            </p>
          )}
          <Hd level={2} demo={demo} className={s.listH}>
            Top requests
          </Hd>
          {!list.length ? (
            <p className={`${s.empty} ${s.emptyPage}`}>No requests yet</p>
          ) : (
            <ul className={s.reqs}>
              {list.map((r, k) => {
                const q = REQ[r.status];
                return (
                  <li key={`${r.title}-${k}`} className={s.req}>
                    <span className={s.vcell} data-tone={q[1]}>
                      <Icon name="shift" />
                      {showVotes && <b>{r.votes}</b>}
                    </span>
                    <div className={s.reqM}>
                      <div className={s.reqTop}>
                        <span className={s.schip} data-tone={q[1]}>
                          <RequestGlyph status={r.status} />
                          <span>{q[0]}</span>
                        </span>
                        {!demo && (
                          <span className={s.sample} data-tone="gray">
                            Sample
                          </span>
                        )}
                      </div>
                      <Hd level={3} demo={demo}>
                        {r.title}
                      </Hd>
                      {r.body && <p>{r.body}</p>}
                      <div className={s.reqMeta}>
                        <span>{r.who}</span>
                        <span>·</span>
                        <span>{r.when}</span>
                        {r.comments !== undefined && (
                          <>
                            <span>·</span>
                            <span>
                              <Icon name="chat_bubble" /> {r.comments}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <aside className={s.rail}>
          <div className={s.railCard}>
            <Hd level={2} demo={demo}>
              What happens next
            </Hd>
            <ul className={s.how}>
              {(Object.keys(REQ) as RequestStatus[]).map((k) => (
                <li key={k}>
                  <span className={s.mini} data-tone={REQ[k][1]}>
                    <RequestGlyph status={k} />
                  </span>
                  <div>
                    <b>{REQ[k][0]}</b>
                    <span className={s.t}>{REQ[k][2]}</span>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </div>
    </>
  );
}

function Changelog({ name, list = POSTS, demo }: { name: string; list?: PreviewPost[]; demo?: boolean }) {
  return (
    <>
      <div className={s.clHead}>
        <Hd level={1} demo={demo}>
          Changelog
        </Hd>
        <p className={s.lede}>New stuff, better stuff, fixed stuff{name ? `, straight from the ${name} team` : ""}.</p>
      </div>
      <div className={s.grid}>
        <div className={s.rels}>
          {!list.length && <p className={`${s.empty} ${s.emptyPage}`}>Nothing here yet</p>}
          {list.slice(0, 2).map((p, k) => (
            <article key={`${p.title}-${k}`} className={s.rel} data-tone={REL_TONES[k]}>
              <div className={s.relHero}>
                <div className={s.relTxt}>
                  <div className={s.relMeta}>
                    {!demo && (
                      <span className={s.draft}>
                        <Icon name="auto_awesome" />
                        Sample
                      </span>
                    )}
                    <span>{p.date}</span>
                  </div>
                  <Hd level={2} demo={demo}>
                    {p.title}
                  </Hd>
                  {p.tags.some((t) => Object.hasOwn(TAG, t)) && (
                    <div className={s.relTags}>
                      {[...new Set(p.tags)]
                        .filter((t) => Object.hasOwn(TAG, t))
                        .map((t) => (
                          <span key={t} className={s.relTag}>
                            <i data-tone={TAG[t][1]} />
                            {TAG[t][0]}
                          </span>
                        ))}
                    </div>
                  )}
                </div>
                <div className={s.relArt}>
                  <ShapeArt variant={k} />
                </div>
              </div>
              {p.body && (
                <div className={s.relBody}>
                  <p>{p.body}</p>
                </div>
              )}
            </article>
          ))}
          {!demo && (
            <p className={s.hint}>
              <Icon name="new_releases" fill />
              <span>
                <b>Your updates show up here.</b> Post when something ships; followers get an email.
              </span>
            </p>
          )}
        </div>
        <aside className={s.rail}>
          <div className={s.sub} data-tone="amber">
            <Hd level={2} demo={demo}>
              Never miss a release
            </Hd>
            <p>One short email when something ships. No spam.</p>
            <span className={s.fieldMock}>you@company.com</span>
            <span className={`${s.btn} ${s.btnStrong}`}>
              <Icon name="mail" />
              Subscribe
            </span>
          </div>
          {list.length > 0 && (
            <div className={s.railCard}>
              <Hd level={2} demo={demo}>
                Releases
              </Hd>
              <ul className={s.jump}>
                {list.slice(0, 5).map((p, k) => (
                  <li key={`${p.title}-${k}`}>
                    <i data-tone={REL_TONES[k % REL_TONES.length]} />
                    <span>{p.title}</span>
                    <time>{p.short}</time>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>
    </>
  );
}

type Dev = "desk" | "phone";

/**
 * A heading of the previewed page, or a plain div in a demo: the site's home page shows our own board's page inside its own,
 * and that page's headings shouldn't join the home page's outline. The CSS styles both (`h1, .h1` and so on).
 */
function Hd({ level, demo, className, children }: { level: 1 | 2 | 3; demo?: boolean; className?: string; children: ReactNode }) {
  const Tag = demo ? "div" : (`h${level}` as const);
  return <Tag className={[s[`h${level}`], className].filter(Boolean).join(" ")}>{children}</Tag>;
}

/**
 * The page itself at its real width, zoomed by the viewport around it. It scrolls inside its frame, unless `still`:
 * then the frame crops it (the home page's hero, where a scroll trap would get in the way of the page).
 */
export function PreviewViewport({
  brand,
  dev,
  label,
  tab: follow,
  still,
}: {
  brand: PreviewBrand;
  dev: Dev;
  label: string;
  tab?: Section;
  still?: boolean;
}) {
  const vp = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const [pick, setPick] = useState<Section>(follow ?? "roadmap");
  const [entered, setEntered] = useState(false);
  // The page around it can point the preview at a section (sign-up follows the step being edited).
  const [followed, setFollowed] = useState(follow);
  if (follow !== followed) {
    setFollowed(follow);
    if (follow) {
      setPick(follow);
      setEntered(true);
    }
  }
  const on = SECTIONS.filter((x) => brand.sections[x.id]).map((x) => x.id);
  // A demo sits inside another page, which has its own <main>.
  const Main = brand.demo ? "div" : "main";
  const tab = on.includes(pick) ? pick : (on[0] ?? "roadmap");

  useLayoutEffect(() => {
    const v = vp.current;
    const p = page.current;
    if (!v || !p) return;
    const fit = () => {
      const W = v.clientWidth;
      const H = v.clientHeight;
      if (!W) return;
      const z = dev === "phone" ? Math.min(1, (W - 36) / 390) : W / 1280;
      p.style.zoom = z.toFixed(4);
      p.style.minHeight = `${Math.max(0, Math.floor(H / z - (dev === "phone" ? 44 : 0)))}px`;
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(v);
    return () => ro.disconnect();
  }, [dev]);

  return (
    <div ref={vp} className={s.vp} data-dev={dev} data-still={still ? "" : undefined} data-bs role="region" aria-label={label} tabIndex={still ? undefined : 0}>
      <div ref={page} className={s.page} data-dev={dev}>
        <Top
          brand={brand}
          dev={dev}
          tab={tab}
          onTab={(t) => {
            setPick(t);
            setEntered(true);
            vp.current?.scrollTo({ top: 0 });
          }}
        />
        <Main className={s.main} aria-hidden="true">
          <div key={tab} className={`${s.view} ${entered ? s.enter : ""}`}>
            {tab === "roadmap" && <Roadmap brand={brand} dev={dev} />}
            {tab === "requests" && <Requests list={brand.requests} approve={brand.approve} showVotes={brand.showVotes} demo={brand.demo} />}
            {tab === "changelog" && <Changelog name={brand.name.trim()} list={brand.posts} demo={brand.demo} />}
          </div>
        </Main>
      </div>
    </div>
  );
}

/** The preview pane: the address, a live dot, the Desktop / Phone switch and the page. */
export function PreviewStage({
  brand,
  host,
  https,
  dev,
  onDev,
  tab,
}: {
  brand: PreviewBrand;
  host: string;
  https: boolean;
  dev: Dev;
  onDev: (d: Dev) => void;
  tab?: Section;
}) {
  return (
    <div className={s.stage}>
      <div className={s.bar}>
        <span className={s.url}>
          <Icon name={https ? "lock" : "language"} />
          <span>{host}</span>
        </span>
        <span className={s.live}>
          <i />
          Live preview
        </span>
        <span className={s.spacer} />
        <span className={s.devWrap}>
          <span className={`${sg.sg} ${sg.seg} ${s.dev}`} role="group" aria-label="Preview size">
            {(
              [
                ["desk", "Desktop", "desktop_windows"],
                ["phone", "Phone", "smartphone"],
              ] as const
            ).map(([v, label, icon]) => (
              <button key={v} type="button" className={`${sg.piece} ${dev === v ? sg.on : ""}`} aria-pressed={dev === v} onClick={() => onDev(v)}>
                <PieceLayers>
                  <Icon name={icon} fill="auto" />
                  {label}
                </PieceLayers>
              </button>
            ))}
          </span>
        </span>
      </div>
      <PreviewViewport key={dev} brand={brand} dev={dev} label="Live preview of your public page" tab={tab} />
    </div>
  );
}

export type { Dev };
export const previewStyle = (v: string) => ({ "--brand": v }) as CSSProperties;
