"use client";

import { REQUEST_STATUS, type RequestView } from "@/lib/view";
import { useDetail } from "../detail/DetailProvider";
import { RequestChip, StatusChipButton, WaitingChip } from "../ui/Chips";
import { useLocalDate } from "../ui/LocalDate";
import { Vote } from "../ui/Vote";
import styles from "./Requests.module.css";

/**
 * A request in the list: the vote as a tall cell, its status (and roadmap link once accepted), title, who and when.
 * `mine`: one this visitor posted that the cached page doesn't show yet, or that waits for the team's approval
 * (only its author sees those).
 */
export function RequestRow({ request: r, mine }: { request: RequestView; mine?: "posted" | "waiting" }) {
  const { data, openItem, openRequest } = useDetail();
  const created = useLocalDate(r.created);
  const item = r.status === "accepted" && r.itemId ? data.items[r.itemId] : null;
  const itemStatus = item ? data.statuses.find((s) => s.id === item.statusId) : null;
  const waiting = mine === "waiting";
  return (
    <li className={`${styles.req} sl sl--soft`} id={`req-${r.id}`} data-ask-row="">
      <Vote
        target={{ kind: "request", id: r.id }}
        title={r.title}
        votes={r.votes}
        showVotes={data.showVotes}
        size="cell"
        tone={waiting ? "gray" : REQUEST_STATUS[r.status].tone}
        locked={waiting ? "Votes open once the team approves it" : undefined}
      />
      <div className={styles.main}>
        <div className={styles.top}>
          {waiting ? (
            <WaitingChip />
          ) : (
            <RequestChip status={r.status} />
          )}
          {item && itemStatus && (
            <StatusChipButton
              status={itemStatus}
              label={`Roadmap · ${itemStatus.label}`}
              aria-label={`On the roadmap: ${itemStatus.label}. Open item`}
              onClick={() => openItem(item.id)}
            />
          )}
        </div>
        <h3 className={styles.title}>
          {mine ? (
            r.title
          ) : (
            <button type="button" className={styles.link} onClick={() => openRequest(r.id)}>
              {r.title}
            </button>
          )}
        </h3>
        {r.description && <p className={styles.ex}>{r.description}</p>}
        <div className={styles.meta}>
          <span>{r.author}</span>
          <span aria-hidden="true">·</span>
          <span title={created.long}>{created.ago}</span>
          {waiting && (
            <>
              <span aria-hidden="true">·</span>
              <span>Only you can see it until then</span>
            </>
          )}
        </div>
      </div>
    </li>
  );
}
