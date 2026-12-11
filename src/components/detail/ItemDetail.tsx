"use client";

import { mdToHtml } from "@/lib/markdown";
import Link from "next/link";
import { KIND_SHAPE } from "@/lib/shapes";
import { iconButtonClass } from "../ui/Button";
import { StatusChip, TypeChip } from "../ui/Chips";
import { flashWhenReady } from "../ui/flash";
import { Icon } from "../ui/Icon";
import { Deco } from "../ui/Shapes";
import { Vote, VoteText } from "../ui/Vote";
import { useDetail } from "./DetailProvider";
import styles from "./Detail.module.css";

/** A roadmap item: an inset hero in its status colour with the vote as the main action, then the facts. */
export function ItemDetail({ id, titleId, close }: { id: string; titleId: string; close: () => void }) {
  const { data } = useDetail();
  const item = data.items[id];
  const status = data.statuses.find((s) => s.id === item.statusId)!;
  const done = status.kind === "done";

  return (
    <>
      <div className={styles.hero} data-tone={status.tone} data-morph="">
        <Deco shape={KIND_SHAPE[status.kind]} className={styles.deco} />
        <button type="button" className={iconButtonClass(styles.close)} aria-label="Close" onClick={close}>
          <Icon name="close" />
        </button>
        <div className={styles.pills}>
          <StatusChip status={status} onFill />
          <TypeChip type={item.type} pill />
        </div>
        <h2 className={styles.title} id={titleId}>
          {item.title}
        </h2>
        <div className={styles.act} data-ask-row="">
          <Vote target={{ kind: "item", id }} title={item.title} votes={item.votes} showVotes={data.showVotes} size="lg" tone={status.tone} />
          <VoteText target={{ kind: "item", id }} votes={item.votes} showVotes={data.showVotes} className={styles.vt} />
        </div>
      </div>
      <div className={styles.body}>
        {item.description && (
          // Light Markdown from the roadmap editor; mdToHtml escapes everything and adds only p, br, lists, strong, em.
          <div className={styles.desc} dangerouslySetInnerHTML={{ __html: mdToHtml(item.description) }} />
        )}
        <dl className={styles.facts}>
          {done ? (
            <div>
              <dt>Shipped</dt>
              <dd>{item.shipped ? item.shipped.long : "Recently"}</dd>
            </div>
          ) : (
            <div>
              <dt>Expected</dt>
              <dd>{item.target ? item.target.long : <span className={styles.muted}>Not scheduled yet</span>}</dd>
            </div>
          )}
          {item.area && (
            <div>
              <dt>Area</dt>
              <dd>{item.area}</dd>
            </div>
          )}
          <div>
            <dt>Last update</dt>
            <dd>{item.updated.ago}</dd>
          </div>
          <div>
            <dt>Type</dt>
            <dd>{item.type === "bug" ? "Bug fix" : "New feature"}</dd>
          </div>
        </dl>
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
    </>
  );
}
