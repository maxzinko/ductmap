"use client";

import { REQUEST_SHAPE } from "@/lib/shapes";
import { Avatar } from "../admin/Avatar";
import { REQUEST_STATUS } from "@/lib/view";
import { iconButtonClass } from "../ui/Button";
import { RequestChip } from "../ui/Chips";
import { Icon } from "../ui/Icon";
import { Deco } from "../ui/Shapes";
import { StatusGlyph } from "../ui/StatusGlyph";
import { Vote, VoteText } from "../ui/Vote";
import { useDetail } from "./DetailProvider";
import styles from "./Detail.module.css";

/** A feature request: hero in its status colour, the vote, who posted it, and where it went. */
export function RequestDetail({ id, titleId, close }: { id: string; titleId: string; close: () => void }) {
  const { data, openItem } = useDetail();
  const r = data.requests[id];
  const meta = REQUEST_STATUS[r.status];
  const item = r.status === "accepted" && r.itemId ? data.items[r.itemId] : null;
  const itemStatus = item ? data.statuses.find((s) => s.id === item.statusId) : null;

  return (
    <>
      <div className={styles.hero} data-tone={meta.tone} data-morph="">
        <Deco shape={REQUEST_SHAPE[r.status]} className={styles.deco} />
        <button type="button" className={iconButtonClass(styles.close)} aria-label="Close" onClick={close}>
          <Icon name="close" />
        </button>
        <div className={styles.pills}>
          <RequestChip status={r.status} onFill />
        </div>
        <h2 className={styles.title} id={titleId}>
          {r.title}
        </h2>
        <div className={styles.act} data-ask-row="">
          <Vote target={{ kind: "request", id }} title={r.title} votes={r.votes} showVotes={data.showVotes} size="lg" tone={meta.tone} />
          <VoteText target={{ kind: "request", id }} votes={r.votes} showVotes={data.showVotes} className={styles.vt} />
        </div>
      </div>
      <div className={styles.body}>
        {r.description && <p className={styles.desc}>{r.description}</p>}
        <dl className={styles.facts}>
          <div>
            <dt>Posted by</dt>
            <dd>{r.author}</dd>
          </div>
          <div>
            <dt>Posted</dt>
            <dd title={r.created.long}>{r.created.ago}</dd>
          </div>
        </dl>
        {item && itemStatus && (
          <button type="button" className={`${styles.link} sl`} data-tone={itemStatus.tone} onClick={() => openItem(item.id)}>
            <span className={styles.ic}>
              <StatusGlyph kind={itemStatus.kind} size={20} />
            </span>
            <span>
              <span className={styles.k}>On the roadmap · {itemStatus.label}</span>
              <span className={styles.v}>{item.title}</span>
            </span>
            <Icon name="arrow_forward" />
          </button>
        )}
        {r.status === "declined" && !r.declineReason && (
          <p className={styles.note}>We decided not to build this for now, and we revisit these twice a year.</p>
        )}
        {r.status === "declined" && r.declineReason && <Reply by="The team" label="The team said why" text={r.declineReason} />}
        {r.reply && <Reply by={r.reply.by} label={`${r.reply.by} replied`} text={r.reply.text} />}
        {r.status === "review" && <p className={styles.note}>The team is looking at this one. Votes help us decide.</p>}
      </div>
    </>
  );
}

/** The team's answer under a request: a speech bubble with who wrote it (as in the admin, prototype 30). */
function Reply({ by, label, text }: { by: string; label: string; text: string }) {
  return (
    <div className={styles.reply}>
      <Avatar name={by} size={32} />
      <p className={styles.bub}>
        <small>{label}</small>
        {text}
      </p>
    </div>
  );
}
