"use client";

import { useState, type CSSProperties } from "react";
import { lookupWebsite, uploadLogo } from "@/app/admin/settings/actions";
import type { Section } from "@/lib/view";
import { Field, Spinner } from "../../../setup/bits";
import { HEX, onBrand, STRIP } from "../../../setup/brand";
import { PreviewStage, type Dev } from "../../../setup/PublicPreview";
import { LogoTile } from "../../../setup/steps";
import { Button } from "../../../ui/Button";
import { Icon } from "../../../ui/Icon";
import { showWebsite } from "../model";
import { cx, Grp, isLocked, Line, Note, PaidChip, Row, settingsStyles as s, Toggle, useSettings, useSnack } from "../parts";
import { Switch } from "../../../ui/Switch";
import { useBoardId } from "@/components/admin/BoardPin";

const PRESETS = ["#5a3cf0", "#2563eb", "#0d9488", "#16a34a", "#f97316", "#e11d48", "#c026d3", "#18181b"];
const SECTIONS: { id: Section; label: string; say: string }[] = [
  { id: "roadmap", label: "Roadmap", say: "What you’re building, in four clear stages." },
  { id: "requests", label: "Requests", say: "People post ideas and vote. Similar ideas show up while they type." },
  { id: "changelog", label: "Changelog", say: "What shipped, by email and RSS for anyone following along." },
];

/** The live mini public page in the owner's (unsaved) colours, shared by General and Roadmap. */
export function LivePreview() {
  const { work, data } = useSettings();
  const [dev, setDev] = useState<Dev>("desk");
  const g = work.general;
  return (
    <>
      <div className={s.pvw}>
        <PreviewStage
          brand={{
            name: g.name,
            tagline: g.tagline,
            logoUrl: g.logoUrl,
            sections: g.sections,
            statuses: work.statuses,
            showBugs: work.display.showBugs,
            showVotes: work.display.showVotes,
          }}
          host={data.host}
          https={data.publicUrl.startsWith("https:")}
          dev={dev}
          onDev={setDev}
        />
      </div>
      <Note icon="visibility" small className={s.pvwNote}>
        What visitors will see once you save.
      </Note>
    </>
  );
}

export function GeneralSection() {
  const boardId = useBoardId();
  const { work, edit, data, upsell } = useSettings();
  const snack = useSnack();
  const g = work.general;
  const [hex, setHex] = useState<string | null>(null);
  const [logoBusy, setLogoBusy] = useState(false);
  const [webErr, setWebErr] = useState("");
  const [fetching, setFetching] = useState<null | { host: string; logo?: boolean; color?: boolean; done?: boolean }>(null);
  const onCount = Object.values(g.sections).filter(Boolean).length;
  const locked = isLocked(data);

  const upload = async (file: File) => {
    setLogoBusy(true);
    const form = new FormData();
    form.set("file", file);
    const r = await uploadLogo(boardId, form);
    setLogoBusy(false);
    if (!r.ok) return snack.show({ message: r.error });
    edit((w) => {
      w.general.logoUrl = r.url;
    });
  };

  const fetchSite = async () => {
    const raw = g.website.trim();
    const host = raw.replace(/^https?:\/\//i, "").split(/[/?#]/)[0];
    if (!host || !host.includes(".")) return setWebErr(raw ? "That doesn’t look like a web address. Try harbor.app." : "Type your website first, like harbor.app.");
    setWebErr("");
    setFetching({ host });
    const r = await lookupWebsite(boardId, raw);
    if (!r.ok) {
      setFetching(null);
      return setWebErr(r.error);
    }
    const i = r.info;
    edit((w) => {
      w.general.website = showWebsite(i.url);
      if (i.color) w.general.color = i.color.toLowerCase();
      if (i.logoUrl) w.general.logoUrl = i.logoUrl;
      if (!w.general.tagline.trim() && i.tagline) w.general.tagline = i.tagline.slice(0, 140);
    });
    setFetching({ host, logo: !!i.logoUrl, color: !!i.color, done: true });
  };

  return (
    <>
      <Grp title="Your product">
        <Row>
          <div className={s.fId}>
            <label className={s.logoEdit} aria-label="Upload a logo">
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml,image/x-icon"
                className="sr"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void upload(f);
                  e.target.value = "";
                }}
              />
              <LogoTile name={g.name} logoUrl={g.logoUrl} color={g.color} size={64} busy={logoBusy} />
              <span className={s.badge}>
                <Icon name="upload" />
              </span>
            </label>
            <Field
              id="g-name"
              label="Product name"
              placeholder="Harbor"
              maxLength={60}
              value={g.name}
              onChange={(e) => edit((w) => void (w.general.name = e.target.value))}
              error={g.name.trim() ? null : "Your page needs a name."}
              sup={false}
            />
          </div>
          <div className={s.logoActs}>
            {g.logoUrl ? (
              <Button variant="text" size="sm" onClick={() => edit((w) => void (w.general.logoUrl = null))}>
                <Icon name="delete" />
                Remove logo
              </Button>
            ) : (
              <p className={s.sup} style={{ paddingLeft: 0 }}>
                Logo: a square PNG, JPG or SVG works best.
              </p>
            )}
          </div>
        </Row>
        <Row>
          <Field
            id="g-tagline"
            label="Tagline"
            placeholder="What it does, in one line"
            maxLength={140}
            value={g.tagline}
            onChange={(e) => edit((w) => void (w.general.tagline = e.target.value))}
            sup="Shown above the roadmap title."
          />
        </Row>
        <Row>
          <div className={s.row2}>
            <Field
              id="g-web"
              label="Website"
              icon="link"
              placeholder="harbor.app"
              inputMode="url"
              spellCheck={false}
              autoCapitalize="off"
              value={g.website}
              readOnly={!!fetching && !fetching.done}
              onChange={(e) => {
                setWebErr("");
                edit((w) => void (w.general.website = e.target.value));
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void fetchSite();
                }
              }}
              error={webErr || null}
              sup="Your logo on the public page links here. Fetch picks up its logo and colour."
            />
            <Button variant="outlined" onClick={() => void fetchSite()} aria-busy={(!!fetching && !fetching.done) || undefined}>
              {fetching && !fetching.done ? <Spinner /> : <Icon name="auto_awesome" />}
              Fetch
            </Button>
          </div>
          {fetching && (
            <ul className={s.fetch} aria-live="polite">
              {!fetching.done ? (
                <li>
                  <Spinner />
                  Reading {fetching.host}
                </li>
              ) : (
                <>
                  <li className={cx(fetching.logo && s.ok)}>
                    <Icon name={fetching.logo ? "check_circle" : "info"} fill={fetching.logo} />
                    {fetching.logo ? "Found your logo" : "No logo there. Upload one any time."}
                  </li>
                  <li className={cx(fetching.color && s.ok)}>
                    <Icon name={fetching.color ? "check_circle" : "info"} fill={fetching.color} />
                    {fetching.color ? "Picked your brand colour" : "No brand colour there. Pick one below."}
                  </li>
                </>
              )}
            </ul>
          )}
        </Row>
      </Grp>

      <Grp title="Brand colour" hint="Your page’s whole palette comes from this one colour, in light and dark.">
        <Row>
          <div className={s.colorRow}>
            <label className={s.cpick} aria-label="Pick a brand colour" style={{ "--brand": g.color, "--on-brand": onBrand(g.color) } as CSSProperties}>
              <input type="color" value={g.color} onChange={(e) => edit((w) => void (w.general.color = e.target.value.toLowerCase()))} />
              <span>
                <Icon name="palette" />
              </span>
            </label>
            <Field
              id="g-hex"
              label="Hex"
              className={s.hex}
              mono
              maxLength={7}
              spellCheck={false}
              autoCapitalize="off"
              aria-describedby="g-pal"
              value={hex ?? g.color}
              sup={false}
              onFocus={() => setHex(g.color)}
              onBlur={() => setHex(null)}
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
                if (HEX.test(h)) edit((w) => void (w.general.color = h.toLowerCase()));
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
                  aria-pressed={c === g.color.toLowerCase()}
                  onClick={() => edit((w) => void (w.general.color = c))}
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
            <div className={s.palK}>
              <span aria-hidden="true">0</span>
              <span id="g-pal">
                M3 tonal palette from <b>{g.color}</b>
              </span>
              <span aria-hidden="true">100</span>
            </div>
            <div className={s.brandRoles} aria-hidden="true">
              {(
                [
                  ["--pri", "Primary"],
                  ["--pri-c", "Container"],
                  ["--sec-c", "Secondary"],
                  ["--ter-c", "Tertiary"],
                  ["--bg", "Surface"],
                ] as const
              ).map(([v, l]) => (
                <span key={l}>
                  <i style={{ background: `var(${v})` }} />
                  {l}
                </span>
              ))}
            </div>
          </div>
        </Row>
        <Row>
          <LivePreview />
        </Row>
      </Grp>

      <Grp title="On your page" hint="Turn off a part you don’t need. Its link disappears from the page; nothing is deleted.">
        <div className={s.tlist}>
          {SECTIONS.map((x) => {
            const on = g.sections[x.id];
            const last = on && onCount === 1;
            return (
              <Toggle
                key={x.id}
                id={`g-sx-${x.id}`}
                title={x.label}
                sub={last ? "At least one part stays on." : x.say}
                on={on}
                disabled={last}
                onChange={() => edit((w) => void (w.general.sections[x.id] = !w.general.sections[x.id]))}
              />
            );
          })}
        </div>
      </Grp>

      <Grp title="Badge">
        <Row>
          <Line
            id="g-badge"
            title={
              <>
                Show “Made with Ductmap”
                <PaidChip what="Removing the badge" />
              </>
            }
            sub={locked ? "A small link at the bottom of your page. On Pro you can turn it off." : "A small link at the bottom of your public page."}
          >
            <Switch
              checked={locked ? true : g.badge}
              locked={locked}
              onChange={() => (locked ? upsell("Removing the badge") : edit((w) => void (w.general.badge = !w.general.badge)))}
              aria-labelledby="g-badge"
              aria-describedby="g-badge-d"
            />
          </Line>
        </Row>
      </Grp>
    </>
  );
}
