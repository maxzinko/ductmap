"use client";

import { shortDate } from "@/lib/format";
import { mdToHtml } from "@/lib/markdown";
import Link from "next/link";
import { KIND_SHAPE } from "@/lib/shapes";
import { iconButtonClass } from "../ui/Button";
import { flashWhenReady } from "../ui/flash";
import { Icon } from "../ui/Icon";
import { useLocalDate } from "../ui/LocalDate";
import { Deco } from "../ui/Shapes";
import { StatusGlyph } from "../ui/StatusGlyph";
import { Vote } from "../ui/Vote";
import { useDetail } from "./DetailProvider";
import { TipChip } from "./TipChip";
import styles from "./Detail.module.css";

/**
 * A roadmap item: an inset hero in its status colour with the vote as the main action, then the description.
 * The facts are chips at the top of the hero, kept to one row on a phone: status, type and area as icons (their
 * names on hover or tap), then the date in words, whose tip says when the item last changed.
 */
export function ItemDetail({ id, titleId, close }: { id: string; titleId: string; close: () => void }) {
  const { data } = useDetail();
  const item = data.items[id];
  const status = data.statuses.find((s) => s.id === item.statusId)!;
  const done = status.kind === "done";
  const type = item.type === "bug" ? "Bug" : "Feature";
  const updatedAt = useLocalDate(item.updated);
  const updated = `Updated ${updatedAt.ago}`;
  // The date chip: when it shipped, or when it's expected, in few words so the chips fit one row. Its spoken name
  // starts from those words, so voice control finds it by what it shows; the tip and the name add when it changed.
  const date = done
    ? item.shipped
      ? { text: shortDate(item.shipped.iso, true), label: `Shipped ${shortDate(item.shipped.iso, true)}`, tip: `Shipped ${item.shipped.long}` }
      : { text: "Shipped", label: `Shipped. ${updated}`, tip: updated }
    : item.target
      ? { text: item.target.mid, label: `Expected ${item.target.long === "Soon" ? "soon" : item.target.mid}. ${updated}`, tip: updated }
      : { text: "No date yet", label: `No date yet. ${updated}`, tip: updated };
  // Light Markdown from the roadmap editor; mdToHtml escapes everything and adds only p, br, lists, strong, em. A
  // description of only spaces comes back empty, and then there's nothing to show.
  const desc = item.description ? mdToHtml(item.description) : "";
  const hasBody = !!desc || (!!item.entry && data.sections.changelog) || (!!item.request && data.sections.requests);

  return (
    <>
      <div className={styles.hero} data-tone={status.tone} data-morph="">
        <Deco shape={KIND_SHAPE[status.kind]} className={styles.deco} />
        <button type="button" className={iconButtonClass(styles.close)} aria-label="Close" onClick={close}>
          <Icon name="close" />
        </button>
        <div className={styles.pills}>
          <TipChip label={`Status: ${status.label}`} tip={status.label}>
            <StatusGlyph kind={status.kind} />
          </TipChip>
          <TipChip label={`Type: ${type}`} tip={type} bug={item.type === "bug"}>
            <Icon name={item.type === "bug" ? "bug_report" : "auto_awesome"} fill={item.type === "bug"} size={16} />
          </TipChip>
          {item.area && (
            <TipChip label={`Area: ${item.area}`} tip={item.area}>
              <Icon name="folder" size={16} />
            </TipChip>
          )}
          <TipChip label={date.label} tip={date.tip} align="end">
            <Icon name="calendar_month" size={16} />
            <span>{date.text}</span>
          </TipChip>
        </div>
        <h2 className={styles.title} id={titleId}>
          {item.title}
        </h2>
        <div className={styles.act} data-ask-row="">
          <Vote target={{ kind: "item", id }} title={item.title} votes={item.votes} showVotes={data.showVotes} size="lg" tone={status.tone} />
        </div>
      </div>
      {hasBody && (
        <div className={styles.body}>
          {desc && <div className={styles.desc} dangerouslySetInnerHTML={{ __html: desc }} />}
          {item.entry && data.sections.changelog && (
            <Link
              href={`/changelog#entry-${item.entry.id}`}
              className={`${styles.link} sl`}
              data-tone={item.entry.tone}
              onClick={() => {
                close();
                flashWhenReady(`entry-${item.entry!.id}`);
              }}
            >
              <span className={styles.ic}>
                <Icon name="new_releases" fill />
              </span>
              <span>
                <span className={styles.k}>{item.entry.label}</span>
                <span className={styles.v}>{item.entry.title}</span>
              </span>
              <Icon name="arrow_forward" />
            </Link>
          )}
          {item.request && data.sections.requests && (
            <Link
              href={`/requests#req-${item.request.id}`}
              className={`${styles.link} sl`}
              data-tone={item.request.tone}
              onClick={() => {
                close();
                flashWhenReady(`req-${item.request!.id}`);
              }}
            >
              <span className={styles.ic}>
                <Icon name="chat_bubble" fill />
              </span>
              <span>
                <span className={styles.k}>Started as a request by {item.request.author}</span>
                <span className={styles.v}>{item.request.title}</span>
              </span>
              <Icon name="arrow_forward" />
            </Link>
          )}
        </div>
      )}
    </>
  );
}
