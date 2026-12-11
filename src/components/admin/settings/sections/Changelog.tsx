"use client";

import type { HeroArt } from "@/db/schema";
import { shapePath } from "@/lib/shapes";
import { CopyButton } from "../../../setup/bits";
import { Segmented } from "../../../ui/Segmented";
import { cx, Grp, Line, Note, Row, settingsStyles as s, useSettings } from "../parts";
import { plural } from "../model";

const ART: Record<HeroArt, { name: string; sub: string }> = {
  shapes: { name: "Shapes", sub: "Bold M3 shapes in your colours" },
  status: { name: "Shipped green", sub: "The Shipped block’s colour, calm" },
  version: { name: "Big version", sub: "The version number, large" },
  none: { name: "No art", sub: "Title and text only" },
};

/** A small picture of each kind of hero art, in the owner's colours (the [data-bs] scope). */
function ArtSvg({ kind }: { kind: HeroArt }) {
  return (
    <svg viewBox="0 0 240 92" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      {kind === "shapes" && (
        <>
          <rect width="240" height="92" fill="var(--p90)" />
          <path fill="var(--p40)" d={shapePath("cookie12", 168, 58, 50)} />
          <path fill="var(--p80)" d={shapePath("sunny", 70, 30, 30)} />
          <circle cx="214" cy="18" r="10" fill="var(--p60)" />
          <path d="M146 58l14 14 26-28" fill="none" stroke="var(--p100)" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
      {kind === "status" && (
        <g data-tone="green">
          <rect width="240" height="92" fill="var(--t90)" />
          <path fill="var(--t80)" d={shapePath("cookie12", 196, 20, 56)} />
          <circle cx="40" cy="46" r="18" fill="var(--t40)" />
          <path d="M32 46.5l6 6 11-12" fill="none" stroke="var(--t99)" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="70" y="38" width="80" height="8" rx="4" fill="var(--t40)" />
          <rect x="70" y="52" width="52" height="6" rx="3" fill="var(--t70)" />
        </g>
      )}
      {kind === "version" && (
        <>
          <rect width="240" height="92" fill="var(--p40)" />
          <path fill="var(--p30)" d={shapePath("flower", 214, 80, 54)} />
          <text x="20" y="70" fill="var(--p95)" style={{ font: "700 58px/1 var(--f)", letterSpacing: "-2px" }}>
            v2.4
          </text>
        </>
      )}
      {kind === "none" && (
        <>
          <rect width="240" height="92" fill="var(--s-c)" />
          <rect x="20" y="24" width="120" height="10" rx="5" fill="var(--on-s-v)" opacity=".55" />
          <rect x="20" y="44" width="190" height="7" rx="3.5" fill="var(--outline-v)" />
          <rect x="20" y="58" width="160" height="7" rx="3.5" fill="var(--outline-v)" />
        </>
      )}
    </svg>
  );
}

export function ChangelogSection() {
  const { work, edit, data } = useSettings();
  const c = work.changelog;
  const name = work.general.name.trim() || data.board.name;
  const feed = `${data.publicUrl}/changelog.rss`;

  return (
    <>
      <Grp title="Email digest">
        <Row>
          <Line
            id="cl-dig"
            title="How often"
            sub={
              <>
                <b>{plural(data.counts.subscribers, "person", "people")}</b> {data.counts.subscribers === 1 ? "gets" : "get"} {name}’s changelog by email.
              </>
            }
          >
            <Segmented
              label="Email digest frequency"
              options={[
                { value: "instant", label: "Instant" },
                { value: "weekly", label: "Weekly" },
              ]}
              value={c.digest}
              onChange={(v) => edit((w) => void (w.changelog.digest = v))}
            />
          </Line>
          <Note icon="mail" small className={s.mt}>
            {c.digest === "instant" ? "An email for every post, sent the moment you publish." : "One email every Monday morning with the week’s posts. Skipped when nothing shipped."}
          </Note>
        </Row>
      </Grp>

      <Grp title="Emails" id="grp-emails" hid="h-emails" hint={`Every email ${name} sends to voters and subscribers: “it shipped”, replies, the digest.`}>
        <Row>
          <Line id="cl-foot" title="Email footer" />
          <div className={s.mtS}>
            <Segmented
              label="Email footer"
              options={[
                { value: "minimal", label: "Minimal" },
                { value: "links", label: "With your links" },
              ]}
              value={c.emailFooter}
              onChange={(v) => edit((w) => void (w.changelog.emailFooter = v))}
            />
          </div>
          <Note icon="mail" small className={s.mt}>
            {c.emailFooter === "links"
              ? `Adds ${name}’s logo and links to your roadmap, requests, changelog and website.`
              : "Why they got it, unsubscribe and email preferences. Nothing else."}
          </Note>
        </Row>
      </Grp>

      <Grp title="RSS feed">
        <Row>
          <div className={s.snippet}>
            <code>{feed}</code>
            <CopyButton text={feed} />
          </div>
          <p className={s.sup} style={{ paddingLeft: 0 }}>
            Feed readers, Slack and Discord can follow this address. New posts show up within a minute or two.
          </p>
        </Row>
      </Grp>

      <Grp title="Default hero art" hint="New posts start with this. You can change it on any post.">
        <Row>
          <div className={s.rcGrid} role="radiogroup" aria-label="Default hero art" data-bs>
            {(Object.keys(ART) as HeroArt[]).map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                className={cx(s.rc, s.rcArt, "sl")}
                aria-checked={c.defaultArt === k}
                onClick={() => edit((w) => void (w.changelog.defaultArt = k))}
              >
                <span className={s.art}>
                  <ArtSvg kind={k} />
                </span>
                <span className={s.rcT}>
                  <span className={s.rd} aria-hidden="true" />
                  <span>
                    <b>{ART[k].name}</b>
                    <small>{ART[k].sub}</small>
                  </span>
                </span>
              </button>
            ))}
          </div>
        </Row>
      </Grp>
    </>
  );
}
