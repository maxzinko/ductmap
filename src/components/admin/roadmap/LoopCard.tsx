"use client";

import { useId, useMemo } from "react";
import { mailTarget, plannedEmail, shippedEmail } from "@/lib/emails/visitor";
import { Logo } from "../../board/Logo";
import { buttonClass } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import { Switch } from "../../ui/Switch";
import { Avatar, AvatarStack } from "../Avatar";
import { EmailFrame } from "../EmailFrame";
import { type AdminItem, type AdminStatus, type RoadmapData, type Target } from "./model";
import { plural } from "./parts";
import e from "./Editor.module.css";

/**
 * Close the loop (prototype 32): moving an item to Planned or Shipped tells everyone who voted for it. The card says
 * how many people that is, shows the email, and has a switch to skip it this time.
 */
export function LoopCard({
  item,
  to,
  title,
  target,
  notify,
  onNotify,
  preview,
  onPreview,
  inEditor,
  data,
}: {
  item: AdminItem;
  to: AdminStatus;
  title: string;
  target: Target;
  notify: boolean;
  onNotify: () => void;
  preview: boolean;
  onPreview: () => void;
  inEditor?: boolean;
  data: RoadmapData;
}) {
  const labelId = useId();
  const n = item.votes;
  const shipped = to.kind === "done";
  if (!n)
    return (
      <div className={`${e.loop} ${e.off} ${e.loopBox}`} data-tone={to.tone}>
        <span className={e.ic}>
          <Icon name="mail" />
        </span>
        <span>
          <b>Nobody to email yet</b>
          <small>No one has voted for this, so the new status simply shows on the public page.</small>
        </span>
      </div>
    );
  const links = item.links.length ? `, including the voters of ${plural(item.links.length, "linked request")}` : "";
  return (
    <div className={e.loopBox}>
      <div className={`${e.loop} ${notify ? "" : e.off}`} data-tone={to.tone}>
        <span className={e.ic}>
          <Icon name="mail" />
        </span>
        <span aria-live="polite">
          <b>
            {notify ? (
              <>
                <em>{plural(n, "voter")}</em> get{n === 1 ? "s" : ""} an email{inEditor ? " when you save" : ""}
              </>
            ) : (
              "No emails this time"
            )}
          </b>
          <small>
            {notify
              ? `Everyone who voted for it hears it’s ${shipped ? "live" : "planned"}${links}.`
              : `Voters still see “${to.label}” on the public page. You can email them later from the changelog.`}
          </small>
        </span>
        <div className={e.lpRow}>
          <AvatarStack>
            {item.voters.map((v, k) => (
              <Avatar key={k} name={v.name} size={24} />
            ))}
          </AvatarStack>
          <button type="button" className={buttonClass("tonal", "sm")} aria-expanded={preview} onClick={onPreview}>
            <Icon name={preview ? "visibility_off" : "visibility"} />
            {preview ? "Hide preview" : "Preview email"}
          </button>
        </div>
        <div className={e.swRow}>
          <span id={labelId}>Email voters this time</span>
          <Switch checked={notify} onChange={onNotify} aria-labelledby={labelId} />
        </div>
      </div>
      {preview && (
        <div className={e.mailWrap}>
          <EmailPreview item={item} to={to} title={title} target={target} data={data} />
        </div>
      )}
    </div>
  );
}

/**
 * The email voters get, rendered by the same template the server sends ("Your idea shipped" / "It's on the
 * roadmap", src/lib/emails/visitor.ts), addressed to the first voter. Read-only.
 */
export function EmailPreview({ item, to, title, target, data }: { item: AdminItem; to: AdminStatus; title: string; target: Target; data: RoadmapData }) {
  const shipped = to.kind === "done";
  const first = item.voters[0];
  const who = first?.name ?? "there";
  const others = item.votes - 1;
  const b = data.board.mail;
  const mail = useMemo(() => {
    const recipient = { name: first?.name ?? null, unsubscribe: `${b.origin}/v/unsubscribe`, preferences: `${b.origin}/v/preferences` };
    const it = { title, description: item.description, url: `${b.origin}/?item=${item.id}` };
    return shipped
      ? shippedEmail(b, {
          to: recipient,
          reason: "voted",
          item: it,
          since: first ? new Date(`${first.since.slice(0, 10)}T12:00:00Z`) : null,
          rank: item.votes > 1 ? { n: 1, of: item.votes } : null,
          post: null,
          alsoShipped: [],
          by: data.me.name,
        })
      : plannedEmail(b, { to: recipient, reason: "voted", item: it, status: { label: to.label, kind: to.kind }, target: mailTarget(target.kind, target.value), note: null });
  }, [b, first, item.description, item.id, item.votes, shipped, title, target.kind, target.value, to.label, to.kind, data.me.name]);

  return (
    <div className={e.mail} role="group" aria-label="Email preview">
      <div className={e.mailH}>
        <Logo tones={data.board.tones} logoUrl={data.board.logoUrl} small />
        <span>
          <b>{data.board.name}</b>
          to {who}
          {others > 0 ? ` and ${plural(others, "other voter")}` : ""}
        </span>
      </div>
      <div className={e.mailSubj}>
        {mail.subject}
        <small>{mail.preheader}</small>
      </div>
      <EmailFrame html={mail.html} title={`Email preview: ${mail.subject}`} />
    </div>
  );
}
