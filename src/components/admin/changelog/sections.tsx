"use client";

import { useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { uploadArt } from "@/app/admin/changelog/actions";
import { ART_TONES, TONE_NAME, TAG_ORDER, lineId, nextVersion, randomSeed, sortTags, type DraftLine, type ShippedItem } from "@/lib/changelog-draft";
import { isoDay, shortDate, longDate } from "@/lib/format";
import type { NoteTag } from "@/lib/post-body";
import type { ComposerData } from "@/lib/server/admin-changelog";
import { NOTE_TAG } from "@/lib/view";
import { Button, buttonClass, iconButtonClass } from "../../ui/Button";
import { Icon, type IconName } from "../../ui/Icon";
import { Menu, MenuItem } from "../../ui/Menu";
import { Segmented } from "../../ui/Segmented";
import { Deco } from "../../ui/Shapes";
import { useSnackbar } from "../../ui/Snackbar";
import { Switch } from "../../ui/Switch";
import { TextField } from "../../ui/TextField";
import { ArtFill, fmt, plural, whenLabel } from "./bits";
import type { Draft } from "./Composer";
import { Picker } from "./Picker";
import { RichText } from "./RichText";
import s from "./Changelog.module.css";
import { useBoardId } from "@/components/admin/BoardPin";

type Update = (patch: Partial<Draft> | ((d: Draft) => Partial<Draft>)) => void;

/** One editor section: a rounded surface with an icon, a heading and a line under it. */
function Sec({ id, icon, title, sub, children }: { id: string; icon: IconName; title: string; sub?: ReactNode; children: ReactNode }) {
  return (
    <section className={s.sec} aria-labelledby={`${id}-h`}>
      <div className={s.secH}>
        <span className={s.n} data-tone="violet">
          <Icon name={icon} />
        </span>
        <div>
          <h2 id={`${id}-h`}>{title}</h2>
          {sub && <p>{sub}</p>}
        </div>
      </div>
      <div className={s.secB}>{children}</div>
    </section>
  );
}

/* ---------- what shipped ---------- */

export function ItemsSection({ d, data, since, onToggle }: { d: Draft; data: ComposerData; since: string[]; onToggle: (id: string) => void }) {
  return (
    <Sec
      id="sItems"
      icon="rocket_launch"
      title="What shipped"
      sub={d.items.length ? `${plural(d.items.length, "item")} linked. Each adds a line under its tag.` : "Pick shipped items. Each adds a line under its tag."}
    >
      <Picker items={data.items} since={since} picked={d.items} lastDate={data.lastPublished?.date ?? null} selfId={d.id} onToggle={onToggle} />
    </Sec>
  );
}

/* ---------- Draft with AI ---------- */

export function AiBox({
  n,
  enabled,
  busy,
  done,
  tone,
  onTone,
  onRun,
}: {
  n: number;
  enabled: boolean;
  busy: boolean;
  done: boolean;
  tone: "friendly" | "concise" | "detailed";
  onTone: (t: "friendly" | "concise" | "detailed") => void;
  onRun: () => void;
}) {
  return (
    <section className={`${s.ai} ${s.morphy}`} data-tone="violet" aria-labelledby="ai-t" aria-busy={busy || undefined}>
      <Deco shape={["cookie9", "flower"]} className={`${s.deco} ${s.aiDeco}`} />
      <div className={s.aiH}>
        <Icon name="auto_awesome" fill />
        <h2 id="ai-t">Draft with AI</h2>
        <span className={s.aiBadge}>{enabled ? "Optional, uses Gemini" : "Needs a Gemini API key"}</span>
      </div>
      <p>
        {!enabled
          ? "Gemini can write a title and text from the shipped items you pick. It’s off until this instance has a Gemini API key."
          : n
            ? `Writes a title and text from the ${plural(n, "shipped item")} you picked. Nothing goes out until you publish.`
            : "Pick shipped items first. Gemini writes from them."}
      </p>
      {enabled && (
        <div className={s.tone}>
          <span className={s.toneL}>Tone</span>
          <Segmented
            className={s.toneSeg}
            label="Tone"
            value={tone}
            onChange={onTone}
            options={[
              { value: "friendly", label: "Friendly" },
              { value: "concise", label: "Concise" },
              { value: "detailed", label: "Detailed" },
            ]}
          />
        </div>
      )}
      {busy && <div className={s.aiBar} role="progressbar" aria-label="Gemini is writing" />}
      <div className={s.aiGo}>
        {busy ? (
          <span className={s.hint}>Writing from {plural(n, "item")}…</span>
        ) : (
          <Button variant="strong" onClick={onRun} disabled={!enabled || !n}>
            <Icon name={done ? "refresh" : "auto_awesome"} />
            {done ? "Try again" : "Draft with AI"}
          </Button>
        )}
      </div>
      <p className={s.aiNote}>
        {enabled ? "Gemini only sees the items you picked. " : ""}Self-hosted? Bring your own API key: set <code>GEMINI_API_KEY</code>, or add it in{" "}
        <Link href="/admin/settings#ai">Settings</Link>.
      </p>
    </section>
  );
}

/* ---------- words ---------- */

export function WordsSection({
  d,
  data,
  update,
  bodyKey,
  generating,
  play,
  onToast,
}: {
  d: Draft;
  data: ComposerData;
  update: Update;
  bodyKey: number;
  generating: boolean;
  play: number;
  onToast: (m: string) => void;
}) {
  const next = nextVersion(data.versions);
  return (
    <Sec id="sWords" icon="edit" title="Words" sub="A title, and what changed in plain words.">
      <div key={`t${play}`} className={play ? s.aiIn : undefined}>
        <TextField
          className={`${s.field} ${s.bigTitle} ${generating ? s.isGen : ""}`}
          label="Title"
          data-f="title"
          maxLength={100}
          autoComplete="off"
          placeholder="Recurring invoices are here"
          value={d.title}
          onChange={(e) => update({ title: e.target.value })}
        />
      </div>
      <div key={`b${play}`} className={play ? s.aiIn : undefined} style={play ? { animationDelay: "70ms" } : undefined}>
        <RichText
          key={bodyKey}
          initial={d.prose}
          onChange={(prose) => update({ prose })}
          label="Text"
          placeholder="What changed, and why it matters"
          generating={generating}
          onToast={onToast}
        />
      </div>
      <div className={s.two}>
        <div>
          <div className={s.lbl} id="tags-l">
            Tags
          </div>
          <div className={s.chips} role="group" aria-labelledby="tags-l">
            {TAG_ORDER.map((t) => {
              const on = d.tags.includes(t);
              return (
                <button
                  key={t}
                  type="button"
                  className={`${s.chipbtn} sl`}
                  role="checkbox"
                  aria-checked={on}
                  data-tone={NOTE_TAG[t].tone}
                  onClick={() => update((c) => ({ tags: on ? c.tags.filter((x) => x !== t) : sortTags([...c.tags, t]) }))}
                >
                  <Icon name="check" className={s.ck} />
                  <i />
                  {NOTE_TAG[t].label}
                </button>
              );
            })}
          </div>
        </div>
        <div>
          <TextField
            className={s.field}
            label="Version (optional)"
            maxLength={16}
            autoComplete="off"
            placeholder={next}
            value={d.version}
            onChange={(e) => update({ version: e.target.value })}
          />
          {!d.version && (
            <Button variant="text" size="sm" className={s.verSug} onClick={() => update({ version: next })}>
              Use {next}
            </Button>
          )}
        </div>
      </div>
    </Sec>
  );
}

/* ---------- lines ---------- */

export function LinesSection({ d, data, update, play }: { d: Draft; data: ComposerData; update: Update; play: number }) {
  const snack = useSnackbar();
  const box = useRef<HTMLDivElement>(null);
  const focusLine = (id: string, what: "text" | "tag" = "text") =>
    requestAnimationFrame(() => box.current?.querySelector<HTMLElement>(what === "text" ? `[data-line-text="${id}"]` : `[data-line-tag="${id}"]`)?.focus());

  const setTag = (l: DraftLine, tag: NoteTag) => update((c) => ({ lines: c.lines.map((x) => (x.id === l.id ? { ...x, tag } : x)), tags: sortTags([...c.tags, tag]) }));

  return (
    <Sec id="sLines" icon="format_list_bulleted" title="Lines" sub="Short lines under the text, each with its tag.">
      <div ref={box} key={`l${play}`} className={play ? s.aiIn : undefined} style={play ? { animationDelay: "140ms" } : undefined}>
        {d.lines.length ? (
          <ul className={s.lines}>
            {d.lines.map((l) => {
              const item = l.itemId ? data.items.find((i) => i.id === l.itemId) : null;
              const t = NOTE_TAG[l.tag];
              return (
                <li key={l.id} className={s.ln}>
                  <Menu
                    label="Tag"
                    align="start"
                    trigger={(p) => (
                      <button {...p} type="button" className={`${s.ntagBtn} sl`} data-tone={t.tone} data-line-tag={l.id} aria-label={`Tag: ${t.label}. Change tag`}>
                        {t.label}
                        <Icon name="expand_more" />
                      </button>
                    )}
                  >
                    {TAG_ORDER.map((tag) => (
                      <MenuItem
                        key={tag}
                        icon={
                          <span className={s.menuTag} data-tone={NOTE_TAG[tag].tone}>
                            {NOTE_TAG[tag].label.charAt(0)}
                          </span>
                        }
                        checked={l.tag === tag}
                        onSelect={() => setTag(l, tag)}
                      >
                        {NOTE_TAG[tag].label}
                      </MenuItem>
                    ))}
                  </Menu>
                  <div className={s.lnF}>
                    <input
                      className={s.lnIn}
                      data-line-text={l.id}
                      value={l.text}
                      placeholder="What changed"
                      aria-label="Line"
                      autoComplete="off"
                      maxLength={160}
                      onChange={(e) => update((c) => ({ lines: c.lines.map((x) => (x.id === l.id ? { ...x, text: e.target.value } : x)) }))}
                      onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
                    />
                    {item && (
                      <span className={s.lnFrom}>
                        <Icon name="link" />
                        From the roadmap: {item.title}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    className={iconButtonClass()}
                    aria-label="Remove line"
                    onClick={() => {
                      const at = d.lines.findIndex((x) => x.id === l.id);
                      update((c) => ({ lines: c.lines.filter((x) => x.id !== l.id) }));
                      snack.show({
                        message: "Line removed.",
                        action: {
                          label: "Undo",
                          onClick: () => update((c) => ({ lines: [...c.lines.slice(0, at), l, ...c.lines.slice(at)] })),
                        },
                      });
                    }}
                  >
                    <Icon name="close" />
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className={s.hint}>No lines yet. Link a shipped item above, or add one.</p>
        )}
        <div className={s.addRow}>
          <Button
            variant="text"
            size="sm"
            onClick={() => {
              const tag = d.lines.at(-1)?.tag ?? "new";
              const nl: DraftLine = { id: lineId(), tag, text: "", itemId: null };
              update((c) => ({ lines: [...c.lines, nl], tags: sortTags([...c.tags, tag]) }));
              focusLine(nl.id);
            }}
          >
            <Icon name="add" />
            Add a line
          </Button>
        </div>
      </div>
    </Sec>
  );
}

/* ---------- hero art ---------- */

export function ArtSection({ d, update }: { d: Draft; update: Update }) {
  const boardId = useBoardId();
  const snack = useSnackbar();
  const file = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [uploading, setUploading] = useState(false);
  const [over, setOver] = useState(false);
  const [spin, setSpin] = useState(0);
  const a = d.art;

  async function upload(f: File | undefined) {
    if (!f) return;
    if (!/^image\/(png|jpeg|webp|gif)$/.test(f.type)) return snack.show({ message: "That isn’t an image. Try a PNG or JPG." });
    if (f.size > 1024 * 1024) return snack.show({ message: "That image is over 1 MB. Try a smaller one." });
    setUploading(true);
    const form = new FormData();
    form.set("image", f);
    const r = await uploadArt(boardId, form);
    setUploading(false);
    if (!r.ok) return snack.show({ message: r.error });
    setName(f.name);
    update((c) => ({ art: { ...c.art, mode: "image", url: r.url } }));
    snack.show({ message: "Image added. It sits where the shapes go." });
  }

  return (
    <Sec id="sArt" icon="palette" title="Hero art" sub="Made from M3 shapes in your colour, or your own image.">
      <div className={s.artBox}>
        <Segmented
          label="Hero art"
          value={a.mode}
          onChange={(mode) => {
            update((c) => ({ art: { ...c.art, mode } }));
            if (mode === "image" && !a.url) file.current?.click();
          }}
          options={[
            { value: "shapes", label: "Shapes" },
            { value: "image", label: "Image" },
            { value: "none", label: "None" },
          ]}
        />
        <input
          ref={file}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          hidden
          onChange={(e) => {
            void upload(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        {a.mode === "shapes" && (
          <div className={s.artRow}>
            <div className={`${s.artThumb} ${s.morphy} ${spin ? s.spin : ""}`} data-tone={a.color} key={`a${spin}`}>
              <ArtFill art={a} slice />
            </div>
            <div className={s.artCtl}>
              <span className={s.hint}>A new mix of shapes every time you shuffle. They morph when someone hovers the card.</span>
              <button
                type="button"
                className={buttonClass("tonal", "md", s.toneBtn)}
                data-tone={a.color}
                onClick={() => {
                  update((c) => ({ art: { ...c.art, mode: "shapes", seed: randomSeed() } }));
                  setSpin((k) => k + 1);
                }}
              >
                <Icon name="shuffle" />
                Shuffle shapes
              </button>
            </div>
          </div>
        )}
        {a.mode === "image" &&
          (a.url ? (
            <div className={s.artRow}>
              <div className={s.artThumb} data-tone={a.color}>
                <ArtFill art={a} />
              </div>
              <div className={s.imgMeta}>
                <b>{name || "Your image"}</b>
                <span className={s.hint}>Sits where the shapes go, with the same rounded corners.</span>
                <div className={s.row}>
                  <Button variant="text" size="sm" onClick={() => file.current?.click()} disabled={uploading}>
                    <Icon name="upload" />
                    Replace
                  </Button>
                  <Button variant="text" size="sm" onClick={() => update((c) => ({ art: { ...c.art, mode: "shapes" } }))}>
                    <Icon name="shuffle" />
                    Use shapes
                  </Button>
                </div>
              </div>
            </div>
          ) : (
            <button
              type="button"
              className={`${s.drop} sl`}
              data-over={over || undefined}
              aria-busy={uploading || undefined}
              disabled={uploading}
              onClick={() => file.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(true);
              }}
              onDragLeave={() => setOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setOver(false);
                void upload(e.dataTransfer.files?.[0]);
              }}
            >
              <Icon name="upload" />
              {uploading ? "Uploading…" : "Upload an image"}
              <small>PNG or JPG, up to 1 MB, at least 760 × 620 px. It sits where the shapes go.</small>
            </button>
          ))}
        {a.mode === "none" && <p className={s.hint}>Title and text only. The card keeps its colour.</p>}
        <div>
          <div className={s.lbl} id="swl">
            Card colour
          </div>
          <div className={s.swatches} role="radiogroup" aria-labelledby="swl">
            {ART_TONES.map((c) => (
              <button
                key={c}
                type="button"
                className={s.sw}
                role="radio"
                aria-checked={c === a.color}
                aria-label={TONE_NAME[c]}
                title={TONE_NAME[c]}
                data-tone={c}
                onClick={() => update((cur) => ({ art: { ...cur.art, color: c } }))}
              >
                <Icon name="check" />
              </button>
            ))}
          </div>
        </div>
      </div>
    </Sec>
  );
}

/* ---------- when ---------- */

export function WhenSection({ d, update, quick }: { d: Draft; update: Update; quick: string[] }) {
  if (d.status === "published")
    return (
      <Sec id="sWhen" icon="calendar_month" title="When" sub="Already out.">
        <p className={s.hint}>Published on {d.date ? longDate(isoDay(new Date(d.date))) : "an earlier day"}. Editing it doesn’t change the date or send anything.</p>
      </Sec>
    );
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const at = new Date(`${d.sdate}T${d.stime || "09:00"}`);
  const today = new Date();
  const min = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  return (
    <Sec id="sWhen" icon="calendar_month" title="When" sub="Now, or at a time your readers are around.">
      <Segmented
        label="When"
        value={d.when}
        onChange={(when) => update({ when })}
        options={[
          { value: "now", label: "Publish now" },
          { value: "schedule", label: "Schedule" },
        ]}
      />
      {d.when === "schedule" ? (
        <>
          <div className={s.sched}>
            <TextField
              className={s.field}
              label="Date"
              type="date"
              min={min}
              value={d.sdate}
              onChange={(e) => e.target.value && update({ sdate: e.target.value < min ? min : e.target.value })}
            />
            <TextField className={s.field} label="Time" type="time" step={900} value={d.stime} onChange={(e) => e.target.value && update({ stime: e.target.value })} />
          </div>
          <div className={s.chips} role="radiogroup" aria-label="Quick picks">
            {quick.map((q) => {
              const on = d.sdate === q && d.stime === "09:00";
              return (
                <button key={q} type="button" className={`${s.chipbtn} sl`} role="radio" aria-checked={on} data-tone="violet" onClick={() => update({ sdate: q, stime: "09:00" })}>
                  <Icon name="check" className={s.ck} />
                  {whenLabel(new Date(`${q}T09:00`))}
                </button>
              );
            })}
          </div>
          <p className={s.hint}>
            Goes out {Number.isNaN(at.getTime()) ? "then" : whenLabel(at)}, your time ({zone}). The emails follow within a couple of minutes.
          </p>
        </>
      ) : (
        <p className={s.hint}>Goes live the moment you publish. Emails follow a minute later, so Undo can still stop them.</p>
      )}
    </Sec>
  );
}

/* ---------- who hears about it ---------- */

export function NotifySection({
  d,
  data,
  update,
  linked,
  onEmail,
}: {
  d: Draft;
  data: ComposerData;
  update: Update;
  linked: ShippedItem[];
  onEmail: () => void;
}) {
  const voters = linked.reduce((a, i) => a + i.votes, 0);
  const n = linked.length;
  const total = (d.notify.subscribers ? data.subscribers : 0) + (d.notify.voters && n ? voters : 0);
  const toggle = (k: "subscribers" | "voters") => update((c) => ({ notify: { ...c.notify, [k]: !c.notify[k] } }));
  return (
    <Sec
      id="sNotify"
      icon="mail"
      title="Who hears about it"
      sub={
        <>
          <span className={s.num}>{fmt(data.subscribers)}</span> subscribers + <span className={s.num}>{fmt(n ? voters : 0)}</span> voters of linked items
        </>
      }
    >
      {d.status === "published" && d.date && (
        <p className={s.hint}>Already emailed on {shortDate(isoDay(new Date(d.date)))}. Turn these on only to email everyone again.</p>
      )}
      <div className={s.nts}>
        <div className={s.nt}>
          <span className={s.ntIc} data-tone="amber">
            <Icon name="mail" />
          </span>
          <span>
            <b id="lb-subs">
              <span className={s.num}>{fmt(data.subscribers)}</span> {data.subscribers === 1 ? "subscriber" : "subscribers"}
            </b>
            <small>Get the whole post by email</small>
          </span>
          <Switch checked={d.notify.subscribers} onChange={() => toggle("subscribers")} aria-labelledby="lb-subs" />
        </div>
        <div className={s.nt}>
          <span className={s.ntIc} data-tone="green">
            <Icon name="how_to_vote" />
          </span>
          <span>
            <b id="lb-voters">
              <span className={s.num}>{fmt(n ? voters : 0)}</span> voters of linked items
            </b>
            <small>{n ? "Get “Your idea shipped”, with a link to this post" : "Link shipped items to tell the people who voted for them"}</small>
          </span>
          <Switch checked={d.notify.voters && n > 0} disabled={!n} onChange={() => toggle("voters")} aria-labelledby="lb-voters" />
        </div>
      </div>
      <div className={s.ntFoot}>
        <span className={s.tot}>{total ? <><b>{fmt(total)}</b> emails</> : "No emails"}</span>
        <Button variant="text" onClick={onEmail}>
          <Icon name="visibility" />
          Preview email
        </Button>
      </div>
    </Sec>
  );
}
