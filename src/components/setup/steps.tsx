"use client";

import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import { shapePath, type ShapeName } from "@/lib/shapes";
import type { Section, Tone } from "@/lib/view";
import { Button, buttonClass } from "../ui/Button";
import { Icon, type IconName } from "../ui/Icon";
import { PieceLayers, segmentedStyles as sg } from "../ui/Segmented";
import { Switch } from "../ui/Switch";
import { bitsStyles as bs, Code, CopyButton, CopyRows, Field, SecretField, Snippet, Spinner, StateIcon, type State } from "./bits";
import { HEX, onBrand, STRIP } from "./brand";
import { Checks, hostOf } from "./Checks";
import { BACKUP_DB, BACKUP_UPLOADS, UPDATE } from "./HealthPanel";
import type { MailFail, Setup } from "./useSetup";
import type { Provider } from "./types";
import s from "./Setup.module.css";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
const GITHUB = "https://github.com/maxzinko/ductmap";

/** A shape that morphs into `to` while its card is hovered. */
function MorphPath({ from, to, cx: x, cy: y, r, className }: { from: ShapeName; to: ShapeName; cx: number; cy: number; r: number; className?: string }) {
  return <path className={className} d={shapePath(from, x, y, r)} style={{ "--d2": `path('${shapePath(to, x, y, r)}')` } as CSSProperties} />;
}

export function Head({ title, lead }: { title: ReactNode; lead?: ReactNode }) {
  return (
    <header className={s.head}>
      <h1 id="stepTitle" tabIndex={-1}>
        {title}
      </h1>
      {lead && <p className={s.lead}>{lead}</p>}
    </header>
  );
}

/* ======================= 1. Server ======================= */

export function ServerStep({ w }: { w: Setup }) {
  const d = w.data;
  if (!w.unlocked && !d.dbDown) {
    return (
      <>
        <section className={s.tok} aria-labelledby="tokH">
          <svg className={s.tokDeco} viewBox="0 0 100 100" aria-hidden="true">
            <MorphPath from="cookie9" to="flower" cx={60} cy={42} r={40} />
            <MorphPath from="cookie4" to="clover4" cx={14} cy={88} r={11} className={s.b} />
          </svg>
          <p className={s.tokK}>
            <Icon name="key" fill />
            One-time setup token
          </p>
          <h2 id="tokH">Paste the token from your server log</h2>
          <p className={s.tokSub}>It proves you’re the one who started this server, so nobody else can claim it first.</p>
          <div className={cx(s.row2, s.tokRow)}>
            <Field
              id="token"
              label="Setup token"
              className={s.tokField}
              value={w.token}
              onChange={(e) => w.setToken(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              autoCapitalize="characters"
              maxLength={24}
              placeholder="XXXX-XXXX-XXXX"
              readOnly={w.tokenBusy}
              error={w.tokenErr}
              sup="Three groups of four letters and numbers."
            />
            <Button type="submit" variant="filled" aria-busy={w.tokenBusy || undefined}>
              {w.tokenBusy ? <Spinner /> : <Icon name="lock_open" />}
              {w.tokenBusy ? "Checking" : "Unlock"}
            </Button>
          </div>
        </section>
        <section className={s.where} aria-labelledby="whereH">
          <h3 id="whereH">
            <Icon name="help" fill />
            Where’s my token?
          </h3>
          <ol className={bs.nums}>
            <li>
              <div>
                In the folder with your <Code>compose.yaml</Code>, run:
                <Snippet cmd={'docker compose logs app | grep -A 2 "setup token"'} />
              </div>
            </li>
            <li>
              <div>
                Copy the token from lines like these. Yours is different.
                <div className={s.logx} role="img" aria-label="Example: the setup token K3VD-8PQX-2MWA under “enter this setup token”">
                  <span>
                    <span className={s.src}>app-1  | </span> Ductmap isn’t set up yet.
                  </span>
                  <span>
                    <span className={s.src}>app-1  | </span> Open {d.appUrl}/setup and enter this setup token:
                  </span>
                  <span>
                    <span className={s.src}>app-1  | </span>
                  </span>
                  <span>
                    <span className={s.src}>app-1  | </span>
                    {"     "}
                    <mark>K3VD-8PQX-2MWA</mark>
                  </span>
                </div>
              </div>
            </li>
            <li>
              <div>
                Can’t find it, or it stopped working? Restarting the app prints a fresh one:
                <Snippet cmd="docker compose restart app" />
              </div>
            </li>
          </ol>
        </section>
      </>
    );
  }
  return (
    <>
      {w.unlocked && (
        <div className={s.tokDone} data-tone="green">
          <span className={s.ic}>
            <Icon name="lock_open" fill />
          </span>
          <div>
            <b>Setup unlocked</b>
            <small>The token works until you finish. Then it stops working for good.</small>
          </div>
        </div>
      )}
      <div aria-live="polite">
        <Checks
          checks={w.checks}
          checking={w.checking || (!w.checks && !d.dbDown)}
          appUrl={d.appUrl}
          openedOrigin={d.openedOrigin}
          onRecheck={() => void w.runChecks()}
          ignored={w.ignored}
          onIgnore={w.ignore}
        />
      </div>
    </>
  );
}

/* ======================= 2. Owner ======================= */

export function OwnerStep({ w }: { w: Setup }) {
  return (
    <>
      <div className={s.perks}>
        <span className={s.perk}>
          <Icon name="verified_user" fill />
          Owner of this instance
        </span>
        <span className={s.perk}>
          <Icon name="group_add" fill />
          Invite your team later
        </span>
      </div>
      <div className={s.fields}>
        <Field id="ownName" label="Your name" icon="person" autoComplete="name" value={w.owner.name} onChange={(e) => w.setOwner({ name: e.target.value })} error={w.ownerErr.name} maxLength={80} />
        <Field
          id="ownEmail"
          label="Email"
          icon="mail"
          type="email"
          autoComplete="email"
          value={w.owner.email}
          onChange={(e) => w.setOwner({ email: e.target.value })}
          error={w.ownerErr.email}
          sup="You sign in with this. No password: you get a sign-in link, or use GitHub or Google once they’re on."
        />
      </div>
      {w.mailOn ? (
        <div className={cx(bs.info, bs.ok)} data-tone="green">
          <Icon name="mark_email_read" fill />
          <div>
            <b>Email works.</b> Sign-in links go straight to your inbox.
          </div>
        </div>
      ) : (
        <div className={bs.info}>
          <Icon name="info" fill />
          <div>
            <b>Email isn’t set up yet, and that’s fine.</b> You stay signed in on this browser. If you sign in anywhere else before email works, the link
            prints to the server log:
            <Snippet cmd={'docker compose logs app | grep -A 2 "Sign in to"'} />
          </div>
        </div>
      )}
    </>
  );
}

/* ======================= 3. Product ======================= */

const PRESETS = ["#5a3cf0", "#2563eb", "#0d9488", "#16a34a", "#f97316", "#e11d48", "#c026d3", "#18181b"];
const SECTION_INFO: Record<Section, { label: string; say: string }> = {
  roadmap: { label: "Roadmap", say: "What you’re building, in four clear stages." },
  requests: { label: "Requests", say: "People post ideas and vote. Similar ideas show up while they type." },
  changelog: { label: "Changelog", say: "What shipped, by email and RSS for anyone following along." },
};
const STATUS_TONES: Tone[] = ["gray", "violet", "amber", "green"];

function Ill({ id, tones = STATUS_TONES }: { id: Section; tones?: Tone[] }) {
  if (id === "roadmap")
    return (
      <span className={cx(s.ill, s.illRm)}>
        {tones.map((t, k) => (
          <i key={k} data-tone={t} />
        ))}
      </span>
    );
  if (id === "requests")
    return (
      <span className={cx(s.ill, s.illRq)}>
        {[0, 1, 2].map((k) => (
          <i key={k}>
            <em />
            <s />
          </i>
        ))}
      </span>
    );
  return (
    <span className={cx(s.ill, s.illCl)}>
      <i data-tone="violet" />
      <b />
    </span>
  );
}

/** The logo tile: the uploaded image, else the initial on the brand colour, else a placeholder. */
export function LogoTile({ name, logoUrl, color, size, busy }: { name: string; logoUrl: string | null; color: string; size: number; busy?: boolean }) {
  const st = { "--sz": `${size}px`, "--brand": color, "--on-brand": onBrand(color) } as CSSProperties;
  if (busy)
    return (
      <span className={cx(s.lg, s.busy)} style={st}>
        <Spinner />
      </span>
    );
  if (logoUrl)
    return (
      <span className={cx(s.lg, s.img)} style={st}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={logoUrl} alt="" />
      </span>
    );
  if (name.trim())
    return (
      <span className={s.lg} style={st}>
        {name.trim()[0].toUpperCase()}
      </span>
    );
  return (
    <span className={cx(s.lg, s.none)} style={st}>
      <Icon name="image" />
    </span>
  );
}

export type BrandValue = { name: string; tagline: string; color: string; logoUrl: string | null };

/**
 * The brand editor: logo and name, tagline, and the brand colour with its tonal palette. Shared by the setup
 * wizard's product step and the cloud's sign-up (/start). `middle` is a row between the tagline and the colour
 * (the wizard's website field).
 */
export function BrandFields({
  value: p,
  onChange,
  errors,
  onUpload,
  logoBusy,
  middle,
  nameSup,
}: {
  value: BrandValue;
  onChange: (patch: Partial<BrandValue>) => void;
  errors: Partial<Record<string, string>>;
  onUpload: (file: File) => void;
  logoBusy: boolean;
  middle?: ReactNode;
  nameSup?: ReactNode;
}) {
  const [hex, setHex] = useState(p.color);
  const [hexFocused, setHexFocused] = useState(false);
  const shownHex = hexFocused ? hex : p.color;
  return (
    <ul className={s.found}>
      <li className={s.fRow}>
        <div className={s.fId}>
          <label className={s.logoEdit} aria-label="Upload a logo">
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml,image/x-icon"
              className="sr"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onUpload(f);
                e.target.value = "";
              }}
            />
            <LogoTile name={p.name} logoUrl={p.logoUrl} color={p.color} size={64} busy={logoBusy} />
            <span className={s.badge}>
              <Icon name="upload" />
            </span>
          </label>
          <div>
            <Field
              id="prodName"
              label="Product name"
              placeholder="Harbor"
              autoComplete="organization"
              maxLength={60}
              value={p.name}
              onChange={(e) => onChange({ name: e.target.value })}
              error={errors.name}
              sup={nameSup}
            />
          </div>
        </div>
        {p.logoUrl && (
          <div className={s.logoActs}>
            <Button variant="text" size="sm" onClick={() => onChange({ logoUrl: null })}>
              <Icon name="delete" />
              Remove logo
            </Button>
          </div>
        )}
      </li>
      <li className={s.fRow}>
        <Field
          id="tagline"
          label="Tagline (optional)"
          placeholder="What it does, in one line"
          maxLength={140}
          value={p.tagline}
          onChange={(e) => onChange({ tagline: e.target.value })}
          error={errors.tagline}
          sup={errors.tagline ? undefined : false}
        />
      </li>
      {middle}
      <li className={s.fRow}>
        <p className={s.fLbl}>
          <span id="colLbl">Brand colour</span>
          <span>Your page’s palette is made from it</span>
        </p>
        <div className={s.colorRow}>
          <label className={s.cpick} aria-label="Pick a brand colour" style={{ "--brand": p.color, "--on-brand": onBrand(p.color) } as CSSProperties}>
            <input type="color" value={p.color} onChange={(e) => onChange({ color: e.target.value.toLowerCase() })} />
            <span>
              <Icon name="palette" />
            </span>
          </label>
          <Field
            id="hex"
            label="Hex"
            className={s.hex}
            mono
            maxLength={7}
            spellCheck={false}
            autoCapitalize="off"
            aria-describedby="colLbl"
            value={shownHex}
            sup={false}
            onFocus={() => {
              setHex(p.color);
              setHexFocused(true);
            }}
            onBlur={() => setHexFocused(false)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                e.currentTarget.blur();
              }
            }}
            onChange={(e) => {
              const v = e.target.value.trim();
              setHex(v);
              const h = v && v[0] !== "#" ? `#${v}` : v;
              if (HEX.test(h)) onChange({ color: h.toLowerCase() });
            }}
          />
          <div className={s.cpres} role="group" aria-label="Suggested colours">
            {PRESETS.map((c) => (
              <button
                key={c}
                type="button"
                className={cx(s.cpre, "sl")}
                style={{ "--c": c } as CSSProperties}
                aria-label={`Use ${c}`}
                aria-pressed={c === p.color.toLowerCase()}
                onClick={() => onChange({ color: c })}
              />
            ))}
          </div>
        </div>
        <div className={s.palWrap} data-bs>
          <div className={s.pal} aria-hidden="true">
            {STRIP.map((t) => (
              <i key={t} style={{ background: `var(--p${t})` }} />
            ))}
          </div>
          <div className={s.palK} aria-hidden="true">
            <span>0</span>
            <span>M3 tonal palette</span>
            <span>100</span>
          </div>
        </div>
      </li>
    </ul>
  );
}

/**
 * Roadmap, Requests and Changelog as switch cards; at least one stays on. Shared by the wizard and /start.
 * `extra` adds something under a part that's on (/start: who can post requests). `tones` colours the roadmap's
 * little picture.
 */
export function SectionToggles({
  sections,
  onToggle,
  extra,
  tones,
}: {
  sections: Record<Section, boolean>;
  onToggle: (id: Section) => void;
  extra?: (id: Section) => ReactNode;
  tones?: Tone[];
}) {
  const onCount = Object.values(sections).filter(Boolean).length;
  return (
    <ul className={s.sxList}>
      {(Object.keys(SECTION_INFO) as Section[]).map((id) => {
        const on = sections[id];
        const last = on && onCount === 1;
        const more = on ? extra?.(id) : null;
        return (
          <li key={id} className={cx(s.sx, on && s.on)}>
            <div className={s.sxRow}>
              <span className={s.sxIll} data-bs aria-hidden="true">
                <Ill id={id} tones={tones} />
              </span>
              <div className={s.sxT}>
                <b id={`sxL-${id}`}>{SECTION_INFO[id].label}</b>
                <small id={`sxD-${id}`}>{SECTION_INFO[id].say}</small>
              </div>
              <Switch checked={on} onChange={() => onToggle(id)} disabled={last} aria-labelledby={`sxL-${id}`} aria-describedby={`sxD-${id}`} />
            </div>
            {more}
            {last && (
              <p className={s.sxLast}>
                <Icon name="info" />
                At least one part stays on.
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function ProductStep({ w }: { w: Setup }) {
  const p = w.prod;
  const busy = w.lookup?.phase === "run";
  const L = w.lookup;

  const website = (
    <li className={s.fRow}>
      <div className={s.row2}>
        <Field
          id="web"
          label="Website (optional)"
          icon="language"
          inputMode="url"
          spellCheck={false}
          autoCapitalize="off"
          placeholder="harbor.app"
          value={p.web}
          readOnly={busy}
          onChange={(e) => w.setProd({ web: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void w.fetchSite();
            }
          }}
          sup={false}
          aria-invalid={w.prodErr.websiteUrl ? true : undefined}
          aria-describedby="web-help"
        />
        <Button variant="outlined" onClick={() => void w.fetchSite()} aria-busy={busy || undefined}>
          {busy ? <Spinner /> : <Icon name="auto_awesome" />}
          Fetch
        </Button>
      </div>
      {(w.prodErr.websiteUrl || !L) && (
        <div id="web-help" className={cx(bs.sup, w.prodErr.websiteUrl && bs.err)}>
          {w.prodErr.websiteUrl || "We can grab your logo and colour from it."}
        </div>
      )}
      {L && (
        <ul className={s.fetch} aria-live="polite">
          {L.phase === "run" ? (
            <li>
              <Spinner />
              <span>Reading {L.host}</span>
            </li>
          ) : (
            <FetchResult host={L.host} logo={!!L.logo} color={!!L.color} />
          )}
        </ul>
      )}
    </li>
  );

  return (
    <>
      <BrandFields
        value={p}
        onChange={w.setProd}
        errors={w.prodErr}
        onUpload={(f) => void w.upload(f)}
        logoBusy={w.logoBusy}
        middle={website}
        nameSup={p.name.trim() ? "" : "Until you name it, your page says Ductmap."}
      />
      <h3 className={s.secH}>On your page</h3>
      <SectionToggles sections={p.sections} onToggle={w.toggleSection} />
    </>
  );
}

/** What a website read found, as three lines. Shared with /start. */
export function FetchResult({ host, logo, color }: { host: string; logo: boolean; color: boolean }) {
  return (
    <>
      <li className={s.ok}>
        <Icon name="check_circle" fill />
        <span>Read {host}</span>
      </li>
      <li className={cx(logo && s.ok)}>
        {logo ? <Icon name="check_circle" fill /> : <span className={s.dot0} aria-hidden="true" />}
        <span>{logo ? "Found your logo" : "No logo there. Upload one any time."}</span>
      </li>
      <li className={cx(color && s.ok)}>
        {color ? <Icon name="check_circle" fill /> : <span className={s.dot0} aria-hidden="true" />}
        <span>{color ? "Picked your brand colour" : "No brand colour there. Pick one below."}</span>
      </li>
    </>
  );
}

/* ======================= 4. Email ======================= */

const PROVIDERS: { id: Provider; name: string; color: string; hint: ReactNode }[] = [
  {
    id: "resend",
    name: "Resend",
    color: "#111111",
    hint: (
      <>
        The username is <b>resend</b>. The password is an API key that starts with <Code>re_</Code>.
      </>
    ),
  },
  { id: "postmark", name: "Postmark", color: "#ffcc00", hint: "Use your Server API token as both the username and the password." },
  { id: "mailgun", name: "Mailgun", color: "#f06b66", hint: "SMTP credentials are under Sending → Domain settings → SMTP credentials." },
  {
    id: "ses",
    name: "Amazon SES",
    color: "#ff9900",
    hint: "Make SMTP credentials in the SES console. They aren’t your AWS access keys. Change eu-west-1 to your region.",
  },
  { id: "other", name: "Something else", color: "#787585", hint: "Any SMTP server works. Your host’s docs list the server address and port." },
];

const isLocal = (h: string) => /^(localhost|127\.|0\.0\.0\.0|::1$)/.test(h.toLowerCase());

/** Plain words for why the test email didn't go out, by the kind of failure the server saw. */
function explain(f: MailFail, docker: boolean, from: string): { title: string; fix: ReactNode } {
  const at = `${f.host}:${f.port}`;
  const hint = PROVIDERS.find((p) => p.id === f.provider && p.id !== "other")?.hint;
  switch (f.kind) {
    case "refused":
      return {
        title: `Couldn’t reach ${at}`,
        fix:
          isLocal(f.host) && docker ? (
            <>
              Inside Docker, <b>localhost</b> is the Ductmap container itself. Use your mail server’s name, or <Code>host.docker.internal</Code> for one
              running on this machine.
            </>
          ) : (
            "Nothing answered on that port. Check the port number, and that the mail server is running and lets this server in."
          ),
      };
    case "not-found":
      return { title: `Couldn’t find ${f.host}`, fix: "Check the spelling of the server address. Your provider’s docs list it." };
    case "timeout":
      return f.port === "25"
        ? {
            title: "Port 25 timed out",
            fix: (
              <>
                Many hosts and clouds block port 25. Try <b>587</b> with STARTTLS, or <b>465</b> with TLS.
              </>
            ),
          }
        : {
            title: `${at} didn’t answer in time`,
            fix: (
              <>
                A firewall may be blocking it, or the port is wrong. Most providers use <b>587</b> with STARTTLS, or <b>465</b> with TLS.
              </>
            ),
          };
    case "auth":
      return {
        title: "The server said no to that username and password",
        fix: hint ?? "Check the username and password. Many providers want an API key or an app password here, not your account password.",
      };
    case "tls":
      return {
        title: "The secure connection didn’t work",
        fix: (
          <>
            Match Security to the port: <b>STARTTLS</b> for 587, <b>TLS</b> for 465. Use None only for a test server on your own network.
          </>
        ),
      };
    case "sender":
      return { title: `The server wouldn’t send from ${from}`, fix: "Use an address on a domain your provider lets you send from, and check it’s verified there." };
    default:
      return { title: f.error, fix: "The server’s answer is above. Your provider’s docs or support can tell you what it means." };
  }
}

export function EmailStep({ w }: { w: Setup }) {
  const d = w.data;
  const m = w.mail;
  if (w.mailEnv) {
    const smtp = d.email.smtp!;
    return (
      <div className={cx(bs.info, bs.ok, s.envCard)} data-tone="green">
        <Icon name="mark_email_read" fill />
        <div>
          <b>Set in the environment.</b> Email goes out through <Code>SMTP_URL</Code> from your <Code>.env</Code>, so there’s nothing to fill in here.
          <dl>
            <dt>Server</dt>
            <dd>
              {smtp.host}:{smtp.port}
            </dd>
            <dt>From</dt>
            <dd>{smtp.from}</dd>
          </dl>
        </div>
      </div>
    );
  }
  if (w.mailSkipped) {
    return (
      <div className={bs.info}>
        <Icon name="schedule" fill />
        <div>
          <b>Skipped for now.</b> Sign-in links and notifications print to the server log until you set up email:
          <Snippet cmd={'docker compose logs app | grep -A 2 "Sign in to"'} />
          <Button size="sm" onClick={w.unskip} style={{ marginTop: 10, background: "var(--on-ter-c)", color: "var(--ter-c)" }}>
            <Icon name="mail" />
            Set up email now
          </Button>
        </div>
      </div>
    );
  }
  const prov = PROVIDERS.find((p) => p.id === m.provider);
  const sending = w.mailPhase === "sending";
  const fail = w.mailPhase === "fail" && w.mailFail ? explain(w.mailFail, d.docker, m.from) : null;
  const passwordSup = w.hasPassword && !m.password ? "Saved. Leave it blank to keep it." : undefined;

  return (
    <>
      <p className={s.fLbl2} id="provL">
        Who sends your email?
      </p>
      <div className={s.provs} role="group" aria-labelledby="provL">
        {PROVIDERS.map((p) => (
          <button key={p.id} type="button" className={cx(s.prov, "sl")} aria-pressed={m.provider === p.id} onClick={() => w.pickProvider(p.id)}>
            <i style={{ "--c": p.color } as CSSProperties} />
            {p.name}
          </button>
        ))}
      </div>
      {prov && (
        <p className={s.provHint}>
          <Icon name="info" fill />
          <span>{prov.hint}</span>
        </p>
      )}
      <div className={s.mailForm}>
        <div className={s.grid2}>
          <Field
            id="m-host"
            label="SMTP server"
            mono
            placeholder="smtp.example.com"
            autoCapitalize="off"
            spellCheck={false}
            value={m.host}
            onChange={(e) => w.editMail({ host: e.target.value })}
            error={w.mailErr.host}
          />
          <Field id="m-port" label="Port" inputMode="numeric" maxLength={5} value={m.port} onChange={(e) => w.editMail({ port: e.target.value })} error={w.mailErr.port} />
        </div>
        <div className={s.secrow}>
          <span id="secL">Security</span>
          <div className={cx(sg.sg, sg.seg, s.seg)} role="group" aria-labelledby="secL">
            {(
              [
                ["starttls", "STARTTLS"],
                ["tls", "TLS"],
                ["none", "None"],
              ] as const
            ).map(([v, label]) => (
              <button key={v} type="button" className={cx(sg.piece, m.security === v && sg.on)} aria-pressed={m.security === v} onClick={() => w.editMail({ security: v })}>
                <PieceLayers>{label}</PieceLayers>
              </button>
            ))}
          </div>
        </div>
        <Field
          id="m-user"
          label="Username"
          mono
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          value={m.user}
          onChange={(e) => w.editMail({ user: e.target.value })}
          error={w.mailErr.user}
        />
        <SecretField id="m-password" label="Password or API key" value={m.password} onChange={(e) => w.editMail({ password: e.target.value })} sup={passwordSup} error={w.mailErr.password} />
        <Field
          id="m-from"
          label="From"
          placeholder="Harbor <roadmap@harbor.app>"
          value={m.from}
          onChange={(e) => w.editMail({ from: e.target.value })}
          error={w.mailErr.from}
          sup="The name and address people see. Use a domain your provider lets you send from."
        />
      </div>

      <section className={s.test} aria-labelledby="testH">
        <h3 id="testH">
          <Icon name="send" fill />
          Send a test email
        </h3>
        <div className={s.row2}>
          <Field
            id="m-to"
            label="Send it to"
            type="email"
            icon="mail"
            autoComplete="email"
            value={m.to}
            onChange={(e) => w.editMail({ to: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void w.sendTest();
              }
            }}
            error={w.mailErr.to}
          />
          <Button id="mailTest" variant="filled" onClick={() => void w.sendTest()} aria-disabled={sending || undefined}>
            {sending ? <Spinner /> : <Icon name="send" />}
            {sending ? "Sending" : "Send test"}
          </Button>
        </div>
        <div aria-live="polite">
          {sending && (
            <p className={s.sending}>
              <Spinner />
              Sending to {m.to.trim()} through {m.host.trim()}:{m.port.trim()}…
            </p>
          )}
          {w.mailPhase === "ok" && (
            <div className={cx(bs.res, bs.ok)} data-tone="green">
              <Icon name="mark_email_read" fill />
              <div>
                <b>Sent.</b> Look in {m.to.trim()} for “Email works for {w.prod.name.trim() || "Ductmap"}”. Peek in spam too.
              </div>
            </div>
          )}
          {fail && (
            <div className={cx(bs.res, bs.bad)}>
              <Icon name="error" fill />
              <div>
                <b>{fail.title}</b>
                {w.mailFail?.reply && <code className={bs.reply}>{w.mailFail.reply}</code>}
                <p style={{ marginTop: 8 }}>{fail.fix}</p>
                <div className={bs.racts}>
                  <Button variant="filled" size="sm" className={bs.onErr} onClick={() => void w.sendTest()}>
                    <Icon name="refresh" />
                    Try again
                  </Button>
                  <Button variant="text" size="sm" className={bs.onErrText} onClick={() => void w.saveAnyway()}>
                    Save anyway
                  </Button>
                </div>
              </div>
            </div>
          )}
          {w.mailPhase === "idle" && w.mailSaved === "untested" && !w.mailDirty && (
            <div className={cx(bs.res, bs.idle)}>
              <Icon name="info" />
              <div>Saved without a working test. If sending fails, links fall back to the server log.</div>
            </div>
          )}
          {w.mailPhase === "idle" && w.mailSaved === "db" && !w.mailDirty && (
            <div className={cx(bs.res, bs.idle)}>
              <Icon name="info" />
              <div>These settings are saved. Send a test to be sure they still work, or go on.</div>
            </div>
          )}
          {w.mailPhase === "idle" && w.mailDirty && (
            <div className={cx(bs.res, bs.idle)}>
              <Icon name="edit" />
              <div>Changed since the last test. Send another to be sure.</div>
            </div>
          )}
        </div>
      </section>

      <p className={s.skipLine}>
        <Icon name="schedule" />
        <span>
          No SMTP server yet?{" "}
          <button type="button" className={s.linkish} onClick={() => void w.skipMail()}>
            Skip for now
          </button>
          . Sign-in links print to the server log until you set it up.
        </span>
      </p>
      <p className={s.fine}>
        Prefer config files? Put <Code>SMTP_URL</Code> and <Code>EMAIL_FROM</Code> in <Code>.env</Code> instead; they win over this form.
      </p>
    </>
  );
}

/* ======================= 5. Extras ======================= */

const MARK = {
  github: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M12 2a10 10 0 0 0-3.16 19.49c.5.09.68-.22.68-.48v-1.7c-2.78.6-3.37-1.34-3.37-1.34-.45-1.16-1.11-1.47-1.11-1.47-.91-.62.07-.61.07-.61 1 .07 1.53 1.03 1.53 1.03.9 1.52 2.34 1.08 2.91.83.09-.65.35-1.08.63-1.33-2.22-.25-4.55-1.11-4.55-4.94 0-1.09.39-1.98 1.03-2.68-.1-.25-.45-1.27.1-2.65 0 0 .84-.27 2.75 1.02a9.5 9.5 0 0 1 5 0c1.91-1.3 2.75-1.02 2.75-1.02.55 1.38.2 2.4.1 2.65.64.7 1.03 1.59 1.03 2.68 0 3.84-2.34 4.68-4.57 4.93.36.31.68.92.68 1.85v2.75c0 .27.18.58.69.48A10 10 0 0 0 12 2z"
      />
    </svg>
  ),
  google: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M21.6 12.23c0-.68-.06-1.36-.18-2.02H12v3.83h5.39a4.6 4.6 0 0 1-2 3.02v2.5h3.23c1.9-1.75 2.98-4.32 2.98-7.33z" />
      <path fill="#34A853" d="M12 22c2.7 0 4.96-.9 6.62-2.43l-3.23-2.5c-.9.6-2.04.96-3.39.96-2.6 0-4.81-1.76-5.6-4.12H3.07v2.58A10 10 0 0 0 12 22z" />
      <path fill="#FBBC05" d="M6.4 13.9a6 6 0 0 1 0-3.8V7.52H3.07a10 10 0 0 0 0 8.96z" />
      <path fill="#EA4335" d="M12 5.98c1.47 0 2.79.5 3.83 1.5l2.86-2.87A9.6 9.6 0 0 0 12 2 10 10 0 0 0 3.07 7.52L6.4 10.1C7.19 7.74 9.4 5.98 12 5.98z" />
    </svg>
  ),
};

function Extra({
  id,
  title,
  say,
  shape,
  tone,
  icon,
  on,
  locked,
  onToggle,
  children,
}: {
  id: string;
  title: string;
  say: string;
  shape: ShapeName;
  tone: Tone;
  icon: ReactNode;
  on: boolean;
  locked?: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <li className={s.xc}>
      <div className={s.xcRow}>
        <StateIcon state="ok" tone={tone} shape={shape} size={48}>
          {icon}
        </StateIcon>
        <div className={s.xcT}>
          <b id={`xcL-${id}`}>{title}</b>
          <small id={`xcD-${id}`}>{say}</small>
        </div>
        <Switch checked={on} disabled={locked} onChange={onToggle} aria-labelledby={`xcL-${id}`} aria-describedby={`xcD-${id}`} />
      </div>
      {on && <div className={s.xcBody}>{children}</div>}
    </li>
  );
}

function EnvNote({ vars }: { vars: string }) {
  return (
    <div className={cx(bs.info, bs.ok)} data-tone="green" style={{ marginTop: 0 }}>
      <Icon name="check_circle" fill />
      <div>
        <b>Set in the environment.</b> It comes from <Code>{vars}</Code> in your <Code>.env</Code>. Change it there and restart the app.
      </div>
    </div>
  );
}

function LocalNote({ appUrl }: { appUrl: string }) {
  if (!/\/\/(localhost|127\.0\.0\.1)/.test(appUrl)) return null;
  return (
    <div className={bs.info}>
      <Icon name="info" fill />
      <div>
        You’re on <b>localhost</b>, so this works on this computer only. When you move to your own domain, change both addresses to match.
      </div>
    </div>
  );
}

export function ExtrasStep({ w }: { w: Setup }) {
  const d = w.data;
  const { ai, gh, gg } = w;
  const keepSup = "Saved. Leave it blank to keep it.";

  const oauthBody = (which: "gh" | "gg") => {
    const v = which === "gh" ? gh : gg;
    const set = which === "gh" ? w.setGh : w.setGg;
    if (v.env) return <EnvNote vars={which === "gh" ? "GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET" : "GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET"} />;
    const edit = (patch: { id?: string; secret?: string }) =>
      set((o) => ({ ...o, ...patch, err: { ...o.err, ...(patch.id !== undefined && { id: undefined }), ...(patch.secret !== undefined && { secret: undefined }) } }));
    return (
      <>
        <ol className={bs.nums}>
          {which === "gh" ? (
            <li>
              <div>
                On GitHub, open{" "}
                <a href="https://github.com/settings/applications/new" target="_blank" rel="noopener noreferrer">
                  Settings → Developer settings → New OAuth app
                </a>
                .
              </div>
            </li>
          ) : (
            <li>
              <div>
                In{" "}
                <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noopener noreferrer">
                  Google Cloud → Credentials
                </a>
                , choose <b>Create credentials → OAuth client ID</b>, then <b>Web application</b>.
              </div>
            </li>
          )}
          <li>
            <div>
              Copy these two in:
              <CopyRows
                rows={
                  which === "gh"
                    ? [
                        ["Homepage URL", d.appUrl],
                        ["Authorization callback URL", d.callbacks.github],
                      ]
                    : [
                        ["Authorized JavaScript origin", d.appUrl],
                        ["Authorized redirect URI", d.callbacks.google],
                      ]
                }
              />
            </div>
          </li>
          <li>
            <div>
              Paste what {which === "gh" ? "GitHub" : "Google"} gives you back:
              <Field
                id={`${which}Id`}
                className={s.stepFld}
                label="Client ID"
                mono
                autoCapitalize="off"
                spellCheck={false}
                autoComplete="off"
                value={v.id}
                onChange={(e) => edit({ id: e.target.value })}
                error={v.err.id}
                sup={which === "gg" ? "Ends with .apps.googleusercontent.com" : undefined}
              />
              <SecretField
                id={`${which}Secret`}
                label="Client secret"
                value={v.secret}
                onChange={(e) => edit({ secret: e.target.value })}
                error={v.err.secret}
                sup={v.stored && !v.secret ? keepSup : which === "gh" ? "Press “Generate a new client secret” on GitHub to get one." : undefined}
              />
            </div>
          </li>
        </ol>
        <LocalNote appUrl={d.appUrl} />
      </>
    );
  };

  return (
    <ul className={s.xcList}>
      <Extra
        id="ai"
        title="AI helpers, with Gemini"
        say="Spot duplicate requests, draft changelog posts, sum up long threads."
        shape="cookie9"
        tone="violet"
        icon={<Icon name="auto_awesome" fill className={bs.sym} />}
        on={ai.on}
        locked={ai.env}
        onToggle={() => w.setAi((a) => ({ ...a, on: !a.on, err: "" }))}
      >
        <ul className={s.gives}>
          <li>
            <Icon name="difference" fill />
            <span>
              <b>Duplicate spotting.</b> While someone types a request, similar ones show up, so they vote instead of posting it twice.
            </span>
          </li>
          <li>
            <Icon name="edit_note" fill />
            <span>
              <b>Changelog drafts.</b> Pick the shipped items and get a first draft to edit.
            </span>
          </li>
          <li>
            <Icon name="summarize" fill />
            <span>
              <b>Request summaries.</b> Long threads, boiled down to a few lines.
            </span>
          </li>
        </ul>
        {ai.env ? (
          <EnvNote vars="GEMINI_API_KEY" />
        ) : (
          <>
            <ol className={bs.nums}>
              <li>
                <div>
                  Get a free API key from{" "}
                  <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">
                    Google AI Studio
                  </a>
                  .
                </div>
              </li>
              <li>
                <div>
                  Paste it here and test it:
                  <div className={cx(s.row2, s.keyRow)}>
                    <SecretField
                      id="aiKey"
                      label="Gemini API key"
                      value={ai.key}
                      onChange={(e) => w.setAi((a) => ({ ...a, key: e.target.value, phase: "idle", err: "" }))}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void w.testKey();
                        }
                      }}
                      error={ai.err}
                      sup={ai.stored && !ai.key ? "Saved and working. Paste a new key to replace it." : "Starts with AIza."}
                    />
                    <Button variant="filled" onClick={() => void w.testKey()} aria-disabled={ai.phase === "testing" || undefined}>
                      {ai.phase === "testing" ? <Spinner /> : <Icon name="bolt" />}
                      {ai.phase === "testing" ? "Testing" : "Test key"}
                    </Button>
                  </div>
                  {ai.phase === "ok" && (
                    <div className={cx(bs.res, bs.ok)} data-tone="green">
                      <Icon name="check_circle" fill />
                      <div>
                        <b>The key works.</b> AI helpers are ready.
                      </div>
                    </div>
                  )}
                </div>
              </li>
            </ol>
            <p className={s.fine}>The key stays on this server; requests go from it straight to Google. Switch this off and the AI bits simply disappear.</p>
          </>
        )}
      </Extra>
      <Extra
        id="gh"
        title="Sign in with GitHub"
        say="Handy when your team and your users live on GitHub."
        shape="clover4"
        tone="gray"
        icon={<span className={bs.mk}>{MARK.github}</span>}
        on={gh.on}
        locked={gh.env}
        onToggle={() => w.setGh((g) => ({ ...g, on: !g.on, err: {} }))}
      >
        {oauthBody("gh")}
      </Extra>
      <Extra
        id="gg"
        title="Sign in with Google"
        say="One click for anyone with a Google account."
        shape="cookie12"
        tone="blue"
        icon={<span className={bs.mk}>{MARK.google}</span>}
        on={gg.on}
        locked={gg.env}
        onToggle={() => w.setGg((g) => ({ ...g, on: !g.on, err: {} }))}
      >
        {oauthBody("gg")}
      </Extra>
    </ul>
  );
}

/* ======================= Done ======================= */

const CELEBRATE: [ShapeName, string, number, number, number][] = [
  ["cookie12", "a", 440, 150, 112],
  ["sunny", "b", 300, 36, 42],
  ["flower", "c", 500, 370, 66],
  ["clover4", "e", 360, 300, 26],
  ["cookie9", "b", 262, 112, 14],
];

/** The shapes that burst behind "You’re live". */
export function Celebrate() {
  const [go, setGo] = useState(false);
  useEffect(() => {
    const r = requestAnimationFrame(() => requestAnimationFrame(() => setGo(true)));
    return () => cancelAnimationFrame(r);
  }, []);
  return (
    <svg className={cx(s.celebrate, go && s.go)} viewBox="0 0 520 420" aria-hidden="true">
      {CELEBRATE.map(([shape, cls, x, y, r], i) => (
        <g key={i} style={{ "--i": i } as CSSProperties}>
          <path className={s[cls]} d={shapePath("circle", x, y, r)} style={{ "--d2": `path('${shapePath(shape, x, y, r)}')` } as CSSProperties} />
        </g>
      ))}
    </svg>
  );
}

export function Card({ tone, icon, title, children }: { tone: Tone; icon: IconName; title: string; children: ReactNode }) {
  return (
    <section className={s.lgCard}>
      <h2>
        <span className={s.ic} data-tone={tone}>
          <Icon name={icon} fill />
        </span>
        {title}
      </h2>
      {children}
    </section>
  );
}

export function DoneStep({ w }: { w: Setup }) {
  const d = w.data;
  const name = w.prod.name.trim();
  const https = d.appUrl.startsWith("https://");
  const urlBad = w.ignored.includes("url") || !!w.checks?.some((c) => c.id === "url" && c.state === "err");
  const todo: { state: State; icon: IconName; title: string; say: string; href?: string; cta?: string }[] = [];
  if (urlBad) todo.push({ state: "warn", icon: "language", title: "Fix APP_URL", say: `Links in emails still point to ${hostOf(d.appUrl)}.`, href: "/admin/health", cta: "Show me how" });
  if (!w.mailOn) todo.push({ state: "todo", icon: "mail", title: "Set up email", say: "Until you do, sign-in links print to the server log. SMTP_URL in .env works any time." });
  if (!(w.ai.on && w.aiReady)) todo.push({ state: "off", icon: "auto_awesome", title: "Try the AI helpers", say: "Add a Gemini key whenever you like: GEMINI_API_KEY in .env." });

  return (
    <>
      <section className={s.liveHero} data-bs>
        <Celebrate />
        <p className={s.k}>
          <Icon name="rocket_launch" fill />
          Setup complete
        </p>
        <h1 id="stepTitle" tabIndex={-1}>
          {name ? `${name} is live` : "You’re live"}
        </h1>
        <p className={s.sub}>Running on your own server. The setup page is closed now, and the token won’t work again.</p>
        <div className={s.urlPill}>
          <span className={s.u}>
            <Icon name={https ? "lock" : "language"} />
            <span>{hostOf(d.appUrl)}</span>
          </span>
          <CopyButton text={d.appUrl} label="Copy link" size="md" className={s.copyLink} />
          <a className={buttonClass("filled")} href="/" target="_blank" rel="noopener">
            <Icon name="visibility" />
            View your page
          </a>
        </div>
      </section>

      {todo.length > 0 && (
        <section className={s.todo} aria-labelledby="todoH">
          <h2 id="todoH">Left for later</h2>
          <p>Nothing here blocks you. You can come back to them any time.</p>
          <ul>
            {todo.map((t) => (
              <li key={t.title}>
                <StateIcon state={t.state} icon={t.state === "warn" ? undefined : t.icon} />
                <div className={s.t}>
                  <b>{t.title}</b>
                  <small>{t.say}</small>
                </div>
                {t.href && (
                  <Link className={buttonClass("tonal", "sm")} href={t.href}>
                    {t.cta}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className={s.lgGrid}>
        <Card tone="amber" icon="backup" title="Back up your data">
          <p>
            Everything lives in two places: the Postgres database and the uploads volume. Back up both, ideally every night, and keep a copy somewhere other
            than this server.
          </p>
          <h3>Database</h3>
          <Snippet cmd={BACKUP_DB} />
          <h3>Uploads</h3>
          <Snippet cmd={BACKUP_UPLOADS} />
        </Card>
        <Card tone="blue" icon="update" title="Updating">
          <p>This gets the newest code, rebuilds and restarts the app. Database changes run by themselves when it starts.</p>
          <Snippet cmd={UPDATE} />
          <p className={s.fine}>
            Back up first, and skim the{" "}
            <a href={`${GITHUB}/releases`} target="_blank" rel="noopener noreferrer">
              release notes
            </a>{" "}
            before a big jump.
          </p>
        </Card>
        <Card tone="green" icon="monitor_heart" title="Instance health">
          <p>
            Everything you checked today, plus email and sign-in, in one place. It lives at <Code>/admin/health</Code>.
          </p>
          <div className={s.lgActs}>
            <Link className={buttonClass("tonal")} href="/admin/health">
              <Icon name="monitor_heart" />
              Open instance health
            </Link>
          </div>
        </Card>
        <Card tone="violet" icon="favorite" title="Star us on GitHub">
          <p>Ductmap is free and open source (AGPL-3.0). A star helps other teams find it, and issues help us fix things.</p>
          <div className={s.lgActs}>
            <a className={buttonClass("tonal")} href={GITHUB} target="_blank" rel="noopener noreferrer">
              <Icon name="star" fill className={s.star} />
              Star on GitHub
            </a>
            <a className={buttonClass("text")} href={`${GITHUB}/issues`} target="_blank" rel="noopener noreferrer">
              Report a problem
            </a>
          </div>
        </Card>
      </div>

      <div className={s.actions}>
        <span className={s.spacer} />
        <Link className={buttonClass("filled", "lg", s.grow)} href="/admin">
          Open the admin
          <Icon name="arrow_forward" className={s.trail} />
        </Link>
      </div>
    </>
  );
}
