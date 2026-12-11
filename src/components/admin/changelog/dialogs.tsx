"use client";

import { useId, useMemo, useState } from "react";
import type { ArtState, ShippedItem } from "@/lib/changelog-draft";
import { postEmail, postNotes, shippedEmail, type MailBoard } from "@/lib/emails/visitor";
import type { NoteTag } from "@/lib/post-body";
import type { Tone } from "@/lib/view";
import { Button, iconButtonClass } from "../../ui/Button";
import { StatusChip } from "../../ui/Chips";
import { Dialog } from "../../ui/Dialog";
import { Icon } from "../../ui/Icon";
import { Segmented } from "../../ui/Segmented";
import { Deco } from "../../ui/Shapes";
import { EmailFrame } from "../EmailFrame";
import { fmt, plural } from "./bits";
import s from "./Changelog.module.css";

export type PublishMode = "publish" | "schedule" | "update";

/**
 * "Ready to publish?" (prototype 33): the post's title in its colour, then who hears about it, with counts, and one
 * button. Publishing emails them (a minute later, so Undo can still stop it; src/lib/server/notify.ts).
 */
export function PublishDialog({
  open,
  onClose,
  onClosed,
  onCommit,
  mode,
  title,
  version,
  tone,
  when,
  host,
  subscribers,
  items,
  notify,
}: {
  open: boolean;
  onClose: () => void;
  onClosed: () => void;
  onCommit: () => Promise<void>;
  mode: PublishMode;
  title: string;
  version: string;
  tone: Tone;
  /** "Goes live now", "Goes out Tue 1 Dec, 09:00", "Live since 4 Nov 2026". */
  when: string;
  host: string;
  subscribers: number;
  items: ShippedItem[];
  notify: { subscribers: boolean; voters: boolean };
}) {
  const titleId = useId();
  const [busy, setBusy] = useState(false);
  const voters = items.reduce((a, i) => a + i.votes, 0);
  const subs = notify.subscribers ? subscribers : 0;
  const vt = notify.voters && items.length ? voters : 0;
  const tot = subs + vt;
  const head = mode === "update" ? "Update this post?" : mode === "schedule" ? "Schedule this post?" : "Ready to publish?";
  const note = tot ? (
    <>
      <b>{fmt(tot)}</b> emails in total, one per person.{" "}
      {mode === "schedule"
        ? "They go out with the post. You can still edit or unschedule it until then."
        : `They go out a minute after you ${mode === "update" ? "update" : "publish"}, so Undo still stops them.`}
    </>
  ) : mode === "update" ? (
    "Nobody gets an email about this change."
  ) : (
    "Nobody gets an email. The post only appears on your changelog."
  );

  return (
    <Dialog open={open} onClose={onClose} onClosed={onClosed} labelledBy={titleId}>
      <div className={`${s.cfHero} ${s.morphy}`} data-tone={tone}>
        <Deco shape={["cookie12", "burst12"]} className={`${s.deco} ${s.cfDeco}`} />
        <button type="button" className={iconButtonClass(s.mClose)} onClick={onClose} aria-label="Close">
          <Icon name="close" />
        </button>
        <div className={s.k}>{head}</div>
        <h2 id={titleId}>{title}</h2>
        <div className={s.m}>
          {version && <span className={s.ver}>v{version}</span>}
          <span>{when}</span>
        </div>
      </div>
      <div className={s.mBody}>
        <div className={s.lbl}>Who hears about it</div>
        <ul className={s.who}>
          <li>
            <span className={s.ic} data-tone="violet">
              <Icon name="public" />
            </span>
            <span>
              <b>{mode === "update" ? "Your public changelog updates" : "Your public changelog"}</b>
              <small>
                {host}
                {mode === "schedule" ? `, ${when.replace(/^Goes out /, "on ")}` : ", right away"}
              </small>
            </span>
            <span />
          </li>
          <li>
            <span className={s.ic} data-tone="amber">
              <Icon name="mail" />
            </span>
            <span>
              <b>{subs ? <><span className="num">{fmt(subscribers)}</span> {subscribers === 1 ? "subscriber" : "subscribers"}</> : "Subscribers"}</b>
              <small>{subs ? "Get the whole post by email" : subscribers ? "Not emailed this time" : "Nobody has subscribed yet"}</small>
            </span>
            {!subs && <span className={s.off}>Off</span>}
          </li>
          <li>
            <span className={s.ic} data-tone="green">
              <Icon name="how_to_vote" />
            </span>
            <span>
              <b>
                {vt ? (
                  <>
                    <span className="num">{fmt(voters)}</span> {voters === 1 ? "voter" : "voters"} of {plural(items.length, "linked item")}
                  </>
                ) : (
                  "Voters of linked items"
                )}
              </b>
              <small>{vt ? "Get “Your idea shipped”, with a link to this post" : items.length ? (voters ? "Not emailed this time" : "Nobody voted for these") : "No linked items, so nobody to tell"}</small>
              {vt > 0 && (
                <span className={s.chiprow}>
                  {items.map((i) => (
                    <StatusChip key={i.id} status={{ kind: "done", label: `${i.title} · ${fmt(i.votes)}`, tone: "green" }} small />
                  ))}
                </span>
              )}
            </span>
            {!vt && <span className={s.off}>Off</span>}
          </li>
        </ul>
        <p className={s.cfTot}>
          <Icon name="info" />
          <span>{note}</span>
        </p>
      </div>
      <div className={s.mFoot}>
        <Button variant="text" onClick={onClose}>
          Cancel
        </Button>
        <Button
          variant="strong"
          data-tone={mode === "schedule" ? "amber" : "green"}
          disabled={busy}
          aria-busy={busy || undefined}
          data-commit=""
          onClick={async () => {
            setBusy(true);
            try {
              await onCommit();
            } finally {
              setBusy(false);
            }
          }}
        >
          <Icon name={mode === "update" ? "check" : mode === "schedule" ? "schedule" : "send"} />
          {mode === "update" ? "Update post" : mode === "schedule" ? "Schedule" : "Publish now"}
        </Button>
      </div>
    </Dialog>
  );
}

/**
 * What lands in inboxes, rendered by the same templates the server sends (src/lib/emails/visitor.ts): the
 * subscribers' email (the whole post) or the voters' "Your idea shipped".
 */
export function EmailDialog({
  open,
  onClose,
  onClosed,
  mail,
  subscribers,
  items,
  postId,
  title,
  version,
  dateIso,
  body,
  tags,
  art,
  live,
}: {
  open: boolean;
  onClose: () => void;
  onClosed: () => void;
  mail: MailBoard;
  subscribers: number;
  items: ShippedItem[];
  postId: string | null;
  title: string;
  version: string;
  dateIso: string;
  body: string;
  tags: NoteTag[];
  art: ArtState;
  live: boolean;
}) {
  const titleId = useId();
  const [kind, setKind] = useState<"subs" | "voters">("subs");
  const k = items.length ? kind : "subs";
  const voters = items.reduce((a, i) => a + i.votes, 0);
  const name = title || "Untitled post";
  const email = useMemo(() => {
    const b = mail;
    const to = { name: "Sam Rivera", unsubscribe: `${b.origin}/v/unsubscribe`, preferences: `${b.origin}/v/preferences` };
    const url = `${b.origin}/changelog${postId ? `#entry-${postId}` : ""}`;
    const itemUrl = (id: string) => `${b.origin}/?item=${id}`;
    if (k === "voters" && items[0])
      return shippedEmail(b, {
        to,
        reason: "voted",
        item: { title: items[0].title, description: items[0].description, url: itemUrl(items[0].id) },
        since: null,
        rank: items[0].votes > 1 ? { n: 1, of: items[0].votes } : null,
        post: { url, notes: postNotes(body) },
        alsoShipped: [],
        by: null,
      });
    return postEmail(b, {
      to,
      post: { title: name, version: version || null, body, tags, tone: art.color, date: new Date(`${dateIso}T12:00:00Z`), url },
      closes: items.map((i) => ({ title: i.title, url: itemUrl(i.id), votes: i.votes })),
      weekly: to.preferences,
    });
  }, [mail, k, items, postId, body, name, version, tags, art.color, dateIso]);

  return (
    <Dialog open={open} onClose={onClose} onClosed={onClosed} labelledBy={titleId} className={s.modalWide}>
      <div className={s.mHead}>
        <h2 id={titleId}>Email preview</h2>
        <p className={s.mSub}>What lands in people’s inboxes{live ? "" : " when this goes out"}.</p>
      </div>
      <button type="button" className={iconButtonClass(s.mClose)} onClick={onClose} aria-label="Close">
        <Icon name="close" />
      </button>
      {items.length > 0 && (
        <div className={s.mailTabs}>
          <Segmented
            label="Email for"
            value={k}
            onChange={setKind}
            options={[
              { value: "subs", label: `Subscribers · ${fmt(subscribers)}` },
              { value: "voters", label: `Voters · ${fmt(voters)}` },
            ]}
          />
        </div>
      )}
      <div className={s.mail}>
        <dl className={s.mailH}>
          <dt>From</dt>
          <dd>
            <b>{mail.name}</b>
          </dd>
          <dt>To</dt>
          <dd>
            {k === "voters"
              ? `Each of the ${plural(voters, "voter")} who hasn’t heard yet, one by one`
              : `Each of your ${plural(subscribers, "subscriber")} on every post, one by one (weekly ones get Monday’s digest)`}
          </dd>
          <dt>Subject</dt>
          <dd>
            <b>{email.subject}</b>
          </dd>
        </dl>
        <EmailFrame html={email.html} title={`Email preview: ${email.subject}`} />
      </div>
    </Dialog>
  );
}
