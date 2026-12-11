"use client";

import type { RequestView } from "@/lib/view";
import { useDetail } from "../detail/DetailProvider";
import { RequestChip } from "../ui/Chips";
import { Icon } from "../ui/Icon";
import { Deco } from "../ui/Shapes";
import { Vote } from "../ui/Vote";
import styles from "./Requests.module.css";

/** The three open ideas with the most votes, as a cyan block above the list. */
export function MostWanted({ requests, showVotes }: { requests: RequestView[]; showVotes: boolean }) {
  const { openRequest } = useDetail();
  return (
    <section className={styles.mw} data-tone="cyan" data-morph="" aria-labelledby="mw-h">
      <Deco shape={["softburst", "sunny"]} className={styles.mwDeco} />
      <header className={styles.mwHead}>
        <h2 id="mw-h">
          <Icon name="local_fire_department" fill />
          Most wanted
        </h2>
        <p>The ideas with the most votes that aren’t on the roadmap yet. One more vote could tip it.</p>
      </header>
      <ol className={styles.mwList}>
        {requests.map((r, k) => (
          <li key={r.id} className={`${styles.mwCard} sl sl--soft`} id={`req-${r.id}`} data-ask-row="">
            <div className={styles.rank}>
              <b aria-hidden="true">{k + 1}</b>
              <RequestChip status={r.status} small />
            </div>
            <h3 className={styles.cardTitle}>
              <button type="button" className={styles.link} onClick={() => openRequest(r.id)}>
                <span className="sr">Number {k + 1}: </span>
                {r.title}
              </button>
            </h3>
            <div className={styles.cardFoot}>
              <div className={styles.cardMeta}>
                <span>{r.author}</span>
              </div>
              <Vote target={{ kind: "request", id: r.id }} title={r.title} votes={r.votes} showVotes={showVotes} size="sm" />
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
