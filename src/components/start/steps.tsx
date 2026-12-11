"use client";

import Link from "next/link";
import { useEffect, useState, type CSSProperties } from "react";
import { signOut } from "@/app/sign-in/actions";
import { emailStartLink } from "@/app/start/actions";
import { CheckEmail } from "@/components/auth/CheckEmail";
import { CodeEntry } from "@/components/auth/CodeEntry";
import { SignInForm } from "@/components/auth/SignInForm";
import { DEFAULT_STATUSES, STATUS_SUGGESTIONS } from "@/db/defaults";
import { FOUNDING, periodPrice } from "@/lib/pricing";
import { finishPath, MAX_ITEMS } from "@/lib/signup";
import { KIND_SHAPE } from "@/lib/shapes";
import type { StatusKind, Tone } from "@/lib/view";
import { Button, buttonClass } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { Segmented } from "../ui/Segmented";
import { ShapeIcon } from "../ui/Shapes";
import { StatusGlyph } from "../ui/StatusGlyph";
import { Switch } from "../ui/Switch";
import { CopyButton, Field, Spinner } from "../setup/bits";
import { BrandFields, Celebrate, FetchResult, Head, LogoTile, SectionToggles } from "../setup/steps";
import type { Onboarding } from "./useOnboarding";
import st from "../setup/Setup.module.css";
import s from "./Start.module.css";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
const KINDS = DEFAULT_STATUSES.map((x) => x.kind);
const MEANS: Record<StatusKind, string> = { backlog: "Not scheduled yet", planned: "Scheduled, not started", progress: "Being built now", done: "Shipped and live" };
const DEFAULT_LABEL = Object.fromEntries(DEFAULT_STATUSES.map((x) => [x.kind, x.label])) as Record<StatusKind, string>;

/* ======================= 1. Website ======================= */

export function WebsiteStep({ w }: { w: Onboarding }) {
  const busy = w.siteSt === "fetching";
  const site = w.draft.site;
  const idle = w.siteSt === "idle";
  // A fresh start on a big screen: the cursor waits in the address field. Phones keep the keyboard down.
  useEffect(() => {
    if (idle && window.matchMedia("(min-width: 681px)").matches) document.getElementById("urlIn")?.focus();
    // on first show only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <>
      <div className={s.urlRow}>
        <Field
          id="urlIn"
          label="Your website"
          icon="language"
          inputMode="url"
          autoComplete="url"
          spellCheck={false}
          autoCapitalize="off"
          placeholder="harbor.app"
          value={w.web}
          readOnly={busy}
          onChange={(e) => w.setWeb(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void w.fetchSite();
            }
          }}
          error={w.errors.url}
          sup={w.siteSt === "idle" ? "Like harbor.app. We only read the page’s name, description, colour and icon." : ""}
        />
        <Button variant={w.siteSt === "idle" ? "filled" : "outlined"} onClick={() => void w.fetchSite()} aria-busy={busy || undefined} disabled={busy}>
          {busy ? <Spinner /> : <Icon name={w.siteSt === "idle" ? "auto_awesome" : "refresh"} />}
          {w.siteSt === "idle" || busy ? "Fetch" : "Fetch again"}
        </Button>
      </div>

      {busy && (
        <ul className={cx(st.fetch, s.fetchBox)} aria-live="polite">
          <li>
            <Spinner />
            <span>Reading {w.web.trim()}</span>
          </li>
        </ul>
      )}

      {(w.siteSt === "found" || w.siteSt === "manual") && (
        <>
          {w.siteSt === "found" && w.found ? (
            <ul className={cx(st.fetch, s.fetchBox)} aria-label="What we found">
              <FetchResult host={w.found.host} logo={w.found.logo} color={w.found.color} />
            </ul>
          ) : w.siteSt === "manual" ? (
            <p className={s.manualNote}>
              <Icon name="info" fill />
              <span>No problem. Add a name and pick a colour; the logo can come later.</span>
            </p>
          ) : (
            <p className={s.foundH}>
              <Icon name="check_circle" fill />
              Your page so far
            </p>
          )}
          <div style={{ marginTop: 12 }}>
            <BrandFields
              value={site}
              onChange={w.editSite}
              errors={w.errors}
              onUpload={(f) => void w.upload(f)}
              logoBusy={w.logoBusy}
              nameSup={site.name.trim() ? false : "It’s the title of your page."}
            />
          </div>
        </>
      )}
    </>
  );
}

/* ======================= 2. Link ======================= */

export function LinkStep({ w }: { w: Onboarding }) {
  const v = w.slugValue;
  const host = `${v || "yourproduct"}.${w.data.rootDomain}`;
  const st0 = w.slugSt;
  const shown = <b>{host}</b>;
  return (
    <>
      <label className={s.slugBox} data-st={st0} htmlFor="slugIn">
        <span className={s.slugL}>Your link</span>
        {/* Grows with what's typed, so the domain sits right after it (a hidden copy of the text sizes the cell). */}
        <span className={s.grow} data-v={v || "yourproduct"}>
          <input
            id="slugIn"
            className={s.slugIn}
            size={1}
            value={v}
            onChange={(e) => w.typeSlug(e.target.value)}
            placeholder="yourproduct"
            autoComplete="off"
            spellCheck={false}
            autoCapitalize="off"
            maxLength={30}
            aria-label={`Your link, before .${w.data.rootDomain}`}
            aria-describedby="slugMsg"
            aria-invalid={st0 === "taken" || st0 === "invalid" || st0 === "reserved" ? true : undefined}
          />
        </span>
        <span className={s.suf} aria-hidden="true">
          .{w.data.rootDomain}
        </span>
      </label>
      <div className={s.slugMsg} id="slugMsg" aria-live="polite">
        {st0 === "checking" ? (
          <>
            <Spinner />
            <span>Checking {shown}…</span>
          </>
        ) : st0 === "ok" ? (
          <>
            <Icon name="check_circle" fill className={s.okIc} />
            <span>{shown} is yours.</span>
          </>
        ) : st0 === "taken" ? (
          <>
            <Icon name="error" fill className={s.badIc} />
            <span>
              {shown} is taken.{w.alternatives.length ? " These are free:" : " Try another."}
            </span>
          </>
        ) : st0 === "reserved" ? (
          <>
            <Icon name="error" fill className={s.badIc} />
            <span>
              {shown} is reserved.{w.alternatives.length ? " These are free:" : " Try another."}
            </span>
          </>
        ) : st0 === "invalid" ? (
          <>
            <Icon name="error" fill className={s.badIc} />
            <span>Use 3 to 30 lowercase letters, numbers or single dashes.</span>
          </>
        ) : st0 === "error" ? (
          <>
            <Icon name="error" fill className={s.badIc} />
            <span>We couldn’t check that link just now. Wait a moment and type it again.</span>
          </>
        ) : (
          <span>Letters, numbers and dashes.</span>
        )}
      </div>
      {(st0 === "taken" || st0 === "reserved") && w.alternatives.length > 0 && (
        <div className={s.chips} role="group" aria-label="Free links">
          {w.alternatives.map((x) => (
            <button key={x} type="button" className={cx(s.chip, "sl")} onClick={() => w.pickSlug(x)}>
              <Icon name="add" />
              {x}.{w.data.rootDomain}
            </button>
          ))}
        </div>
      )}
      <div className={s.card}>
        <p className={s.note}>
          <Icon name="lock" />
          <span>HTTPS is on from the first second.</span>
        </p>
        {w.data.trial && (
          <p className={s.note}>
            <Icon name="language" />
            <span>On Pro, you can add your own domain later in Settings, like roadmap.yourapp.com.</span>
          </p>
        )}
      </div>
    </>
  );
}

/* ======================= 3. Stages ======================= */

export function StatusesStep({ w }: { w: Onboarding }) {
  const d = w.draft;
  return (
    <>
      <ul className={s.stList}>
        {KINDS.map((kind) => {
          const label = d.statuses[kind];
          const hidden = kind === "backlog" && d.hideBacklog;
          const sugs = [DEFAULT_LABEL[kind], ...STATUS_SUGGESTIONS[kind]];
          return (
            <li key={kind} className={cx(s.st, hidden && s.private)} data-tone={w.tones[kind] as Tone}>
              <div className={s.stRow}>
                <span className={s.stBlk} aria-hidden="true">
                  <ShapeIcon shape={KIND_SHAPE[kind]} />
                  <StatusGlyph kind={kind} size={20} />
                </span>
                <input
                  className={s.stName}
                  value={label}
                  maxLength={24}
                  spellCheck={false}
                  aria-label={`Name for the ${DEFAULT_LABEL[kind]} stage`}
                  onChange={(e) => w.nameStatus(kind, e.target.value)}
                  onBlur={() => w.resetStatus(kind)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      e.currentTarget.blur();
                    }
                  }}
                />
                {hidden && (
                  <span className={s.stTag}>
                    <Icon name="visibility_off" />
                    Private
                  </span>
                )}
                <span className={s.stMeans}>{MEANS[kind]}</span>
              </div>
              <div className={s.sugs} role="group" aria-label={`Quick names for ${DEFAULT_LABEL[kind]}`}>
                {sugs.map((g) => (
                  <button key={g} type="button" className={cx(s.sug, "sl")} aria-pressed={g === label.trim()} onClick={() => w.nameStatus(kind, g)}>
                    <Icon name="check" />
                    {g}
                  </button>
                ))}
              </div>
            </li>
          );
        })}
      </ul>
      <div className={s.trow}>
        <div>
          <b id="lbHide">Hide {d.statuses.backlog.trim() || "Backlog"} from the public</b>
          <small>Keep half-baked ideas private. Your team still sees them.</small>
        </div>
        <Switch checked={d.hideBacklog} onChange={w.toggleBacklog} aria-labelledby="lbHide" />
      </div>
    </>
  );
}

/* ======================= 4. Sections ======================= */

export function SectionsStep({ w }: { w: Onboarding }) {
  const d = w.draft;
  return (
    <SectionToggles
      sections={d.sections}
      onToggle={w.toggleSection}
      tones={KINDS.map((k) => w.tones[k])}
      extra={(id) => {
        if (id === "requests")
          return (
            <div className={s.sxX} role="radiogroup" aria-labelledby="whoL">
              <p className={s.sxXl} id="whoL">
                Who can post
              </p>
              {(
                [
                  ["verified", "Anyone with an email", "They confirm their address first, so spam stays out."],
                  ["approve", "Only after you approve", "New ideas wait for a teammate to say yes before they’re public."],
                ] as const
              ).map(([v, title, sub]) => (
                <label key={v} className={s.rad}>
                  <input
                    type="radio"
                    name="who"
                    value={v}
                    checked={d.whoCanPost === v}
                    onChange={() => {
                      w.edit({ whoCanPost: v });
                      w.setTab("requests");
                    }}
                  />
                  <span>
                    <b>{title}</b>
                    <small>{sub}</small>
                  </span>
                </label>
              ))}
            </div>
          );
        // TODO(import): "Import releases from GitHub" goes under Changelog here (each release becomes a post).
        return null;
      }}
    />
  );
}

/* ======================= 5. Items ======================= */

export function ItemsStep({ w }: { w: Onboarding }) {
  const d = w.draft;
  const n = w.items.length;
  return (
    <>
      {/* TODO(import): the "Import from" cards (CSV, GitHub issues, Linear, Trello, Canny, GitHub releases) go here. */}
      <h2 className={st.secH} style={{ marginTop: 0 }}>
        Add a few by hand
      </h2>
      <ul className={s.qa}>
        {w.quick.map((r, k) => (
          <li key={k} className={s.qaRow}>
            <input
              className={s.qaT}
              data-qa={k}
              value={r.title}
              maxLength={80}
              placeholder={["e.g. Dark mode", "e.g. Export to CSV", "e.g. Fix sign in on Safari"][k] ?? "Another item"}
              aria-label={`Item ${k + 1} title`}
              onChange={(e) => w.editRow(k, { title: e.target.value })}
            />
            <Segmented
              label={`Item ${k + 1} type`}
              className={s.type}
              options={[
                { value: "feature", label: "Feature" },
                { value: "bug", label: "Bug" },
              ]}
              value={r.type}
              onChange={(v) => w.editRow(k, { type: v })}
            />
            <select className={s.sel} aria-label={`Item ${k + 1} stage`} value={r.kind} onChange={(e) => w.editRow(k, { kind: e.target.value as StatusKind })}>
              {KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {d.statuses[kind]}
                  {kind === "backlog" && d.hideBacklog ? " (private)" : ""}
                </option>
              ))}
            </select>
          </li>
        ))}
      </ul>
      {w.quick.length < 10 && n < MAX_ITEMS && (
        <Button variant="text" className={s.addRow} onClick={w.addRow}>
          <Icon name="add" />
          Add another
        </Button>
      )}
      <div className={s.sample}>
        <div>
          <b>Or start with sample items</b>
          <small>A few example items, so the page doesn’t look empty. Delete them in the admin when your own arrive.</small>
        </div>
        {w.samples ? (
          <Button id="clearSamples" variant="outlined" onClick={() => w.setSampleData(false)}>
            <Icon name="delete" />
            Clear samples
          </Button>
        ) : (
          <Button id="useSamples" onClick={() => w.setSampleData(true)}>
            <Icon name="auto_awesome" />
            Use sample items
          </Button>
        )}
      </div>
      <p className={s.count} aria-live="polite">
        {n > 0 && (
          <>
            <Icon name="check_circle" fill />
            {n} {n === 1 ? "item" : "items"} on your roadmap
          </>
        )}
      </p>
    </>
  );
}

/* ======================= 6. Account ======================= */

export function AccountStep({ w }: { w: Onboarding }) {
  const d = w.data;
  const site = w.draft.site;
  const id = w.draftId!;
  const next = finishPath(id);
  const a = w.account;
  const wait = a.wait;

  if (a.phase === "sent")
    return (
      <div className={s.auth}>
        <CheckEmail
          email={a.email}
          subject="Sign in to Ductmap"
          minutes={d.linkMinutes}
          wait={wait}
          next={next}
          inline={{
            head: <Head title="Check your inbox" lead={`Your page is saved. Open the link we sent and it goes live. On another device, you’ll confirm with one click. The link works for ${d.linkMinutes} minutes.`} />,
            onCode: () => w.accountPhase("code"),
            onEdit: () => w.accountPhase("pick"),
          }}
        />
      </div>
    );
  if (a.phase === "code")
    return (
      <div className={s.auth}>
        <CodeEntry
          email={a.email}
          minutes={d.linkMinutes}
          wait={wait}
          next={next}
          inline={{
            head: (
              <Head
                title="Enter your code"
                lead={
                  <>
                    It’s the 6 digits in the email we sent to <b>{a.email}</b>.
                  </>
                }
              />
            ),
            onBack: () => w.accountPhase("sent"),
            onRestart: () => w.accountPhase("pick"),
            onSignedIn: (to) => window.location.assign(to),
          }}
        />
      </div>
    );

  return (
    <>
      <div className={s.saved} data-bs>
        <LogoTile name={site.name} logoUrl={site.logoUrl} color={site.color} size={48} />
        <span>
          <b>{site.name || "Your product"}</b>
          <span className={s.u}>{w.host}</span>
        </span>
      </div>
      {d.user ? (
        <>
          <p className={s.signedIn}>
            <Icon name="verified_user" fill />
            <span>
              You’re signed in as <b>{d.user.email}</b>. The page will be yours.
            </span>
          </p>
          {d.elsewhere && (
            <p className={s.elsewhere}>
              <Icon name="info" />
              <span>
                This page was started in another browser. If you didn’t make <b>{site.name || "it"}</b>, don’t put it live: start your own
                instead.
              </span>
            </p>
          )}
          <form action={signOut} className={s.notYou}>
            <button type="submit" className={s.notYouBtn}>
              Not you? Sign out
            </button>
          </form>
          <div className={st.actions}>
            <Button variant="text" onClick={w.back}>
              <Icon name="arrow_back" />
              Back
            </Button>
            <span className={st.spacer} />
            <Button id="nextBtn" variant="filled" size="lg" className={st.grow} onClick={() => void w.putLive()} aria-busy={w.finishing || undefined} disabled={w.finishing}>
              <Icon name="rocket_launch" />
              Put it live
              {w.finishing && <Spinner className={st.trail} />}
            </Button>
          </div>
        </>
      ) : (
        <>
          <div className={s.auth}>
            <SignInForm
              methods={d.methods}
              next={next}
              back={`/start?d=${encodeURIComponent(id)}`}
              defaultEmail=""
              editEmail={false}
              error=""
              order={["github", "google"]}
              link={{
                action: emailStartLink,
                hidden: { d: id },
                help: "We’ll email you a sign-in link and a code. No password to remember.",
                onSent: w.sent,
              }}
            />
          </div>
          <div className={s.perks}>
            {d.trial && (
              <span className={st.perk}>
                <Icon name="auto_awesome" fill />
                {d.trial.days} days of Pro, free
              </span>
            )}
            <span className={st.perk}>
              <Icon name="check_circle" fill />
              No card needed
            </span>
            {d.trial?.founding && (
              <span className={st.perk}>
                <Icon name="star" fill />
                Founding price: {periodPrice(FOUNDING, "monthly")}, locked in for life
              </span>
            )}
          </div>
          <div className={st.actions}>
            <Button variant="text" onClick={w.back}>
              <Icon name="arrow_back" />
              Back
            </Button>
          </div>
          <p className={st.fine}>
            {/* A new tab, so reading them never costs the page being built its place (prototype 31's wording). */}
            By continuing you agree to the{" "}
            <Link href="/terms" target="_blank">
              Terms
              <span className="sr"> (opens in a new tab)</span>
            </Link>{" "}
            and the{" "}
            <Link href="/privacy" target="_blank">
              Privacy Policy
              <span className="sr"> (opens in a new tab)</span>
            </Link>
            . Your page stays out of search
            engines until your email is verified. Signing in with GitHub, Google or the email link does that.
          </p>
        </>
      )}
    </>
  );
}

/* ======================= 7. Live ======================= */

type Ck = "post" | "ask" | "team";
const CK: Record<Ck, [title: string, say: string]> = {
  post: ["Write your first changelog post", "Say hello. Followers hear about every post after this one."],
  ask: ["Ask customers for ideas", "A ready message with your Requests link."],
  team: ["Invite your team", "Teammates sign in with their own email."],
};

export function LiveStep({ w }: { w: Onboarding }) {
  const live = w.data.live!;
  const name = live.name;
  const keys: Ck[] = [...(live.sections.changelog ? (["post"] as const) : []), ...(live.sections.requests ? (["ask"] as const) : []), "team"];
  const store = `ductmap.next.${live.host}`;
  const [done, setDone] = useState<Partial<Record<Ck, boolean>>>({});
  const [open, setOpen] = useState<Ck | null>(null);
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from this browser's storage
      setDone(JSON.parse(localStorage.getItem(store) ?? "{}"));
    } catch {}
  }, [store]);
  const tick = (k: Ck, v = true) =>
    setDone((was) => {
      const now = { ...was, [k]: v };
      try {
        localStorage.setItem(store, JSON.stringify(now));
      } catch {}
      return now;
    });
  const count = keys.filter((k) => done[k]).length;
  const f = keys.length ? count / keys.length : 0;
  const ask = `We just opened a public roadmap for ${name}. Tell us what you’d like next, or vote on other people’s ideas: ${live.requestsUrl}`;

  return (
    <>
      <section className={st.liveHero} data-bs>
        <Celebrate />
        <p className={st.k}>
          <Icon name="rocket_launch" fill />
          {name}’s product map is up
        </p>
        <h1 id="stepTitle" tabIndex={-1}>
          You’re live!
        </h1>
        <p className={st.sub}>Share the link, or finish setting up below. Everything can change later in Settings.</p>
        <div className={st.urlPill}>
          <span className={st.u}>
            <Icon name={live.url.startsWith("https:") ? "lock" : "language"} />
            <span>{live.host}</span>
          </span>
          <CopyButton text={live.url} label="Copy link" size="md" className={st.copyLink} />
          <a className={buttonClass("filled")} href={live.url} target="_blank" rel="noopener">
            <Icon name="open_in_new" />
            Open your page
            <span className="sr"> (opens in a new tab)</span>
          </a>
        </div>
      </section>

      <section className={s.ckl} aria-labelledby="cklH">
        <header className={s.cklH}>
          <div>
            <h2 id="cklH">Next steps</h2>
            <p>Small things that bring your first visitors. Any order, any time.</p>
          </div>
          <div className={s.ring} role="img" aria-label={`${count} of ${keys.length} done`}>
            <svg viewBox="0 0 48 48" aria-hidden="true">
              <path className={s.tr} d="M24 4a20 20 0 1 1 0 40a20 20 0 1 1 0-40" pathLength={100} />
              <path
                className={cx(s.pr, !count && s.zero)}
                d="M24 4a20 20 0 1 1 0 40a20 20 0 1 1 0-40"
                pathLength={100}
                style={{ strokeDashoffset: (100 * (1 - f)).toFixed(1) } as CSSProperties}
              />
            </svg>
            <span aria-hidden="true">
              {count}/{keys.length}
            </span>
          </div>
        </header>
        <ul className={s.cklList}>
          {keys.map((k) => {
            const isOpen = open === k;
            return (
              <li key={k} className={cx(s.ck, done[k] && s.done, isOpen && s.open)}>
                <div className={s.ckRow}>
                  <button type="button" role="checkbox" className={s.ckBox} aria-checked={!!done[k]} aria-labelledby={`ckT-${k}`} onClick={() => tick(k, !done[k])}>
                    <Icon name="check" />
                  </button>
                  <div className={s.ckT}>
                    <b id={`ckT-${k}`}>{CK[k][0]}</b>
                    <small>{CK[k][1]}</small>
                  </div>
                  {k === "ask" ? (
                    <Button size="sm" variant={isOpen ? "text" : "tonal"} aria-expanded={isOpen} aria-controls="ckP-ask" onClick={() => setOpen(isOpen ? null : "ask")}>
                      {isOpen ? "Close" : "Get message"}
                    </Button>
                  ) : (
                    <a className={buttonClass("tonal", "sm")} href={k === "post" ? "/admin/changelog/new" : "/admin/settings#team"} onClick={() => tick(k)}>
                      {k === "post" ? "Write" : "Invite"}
                    </a>
                  )}
                </div>
                {isOpen && (
                  <div className={s.ckPanel} id="ckP-ask">
                    <div className={s.snippet}>
                      <p>{ask}</p>
                      <CopyButton text={ask} onCopied={() => tick("ask")} />
                    </div>
                    <div className={s.snippet}>
                      <p>{live.requestsUrl.replace(/^https?:\/\//, "")}</p>
                      <CopyButton text={live.requestsUrl} label="Copy link" onCopied={() => tick("ask")} />
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {/* TODO(widget): the "Embed it in your app" card (widget snippet) goes here once the widget ships. */}
      {/* TODO(domains): a "Use your own domain" card (to Settings → Domain, or an inline CNAME check) could go here. */}

      <div className={st.actions}>
        <span className={st.spacer} />
        <a className={buttonClass("filled", "lg", st.grow)} href="/admin">
          Go to your dashboard
          <Icon name="arrow_forward" className={st.trail} />
        </a>
      </div>
    </>
  );
}


