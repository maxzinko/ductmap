"use client";

import type { CSSProperties } from "react";
import type { ItemView } from "@/lib/view";
import { useDetail } from "../detail/DetailProvider";
import { TypeChip } from "../ui/Chips";
import { Icon } from "../ui/Icon";
import { Vote } from "../ui/Vote";
import styles from "./Roadmap.module.css";

/** A roadmap item in its block: title (opens the detail), type, target or ship date, votes. */
export function ItemCard({ item, index, badge, showVotes }: { item: ItemView; index: number; badge: "wanted" | "loved" | null; showVotes: boolean }) {
  const { openItem } = useDetail();
  return (
    <li className={`${styles.card} sl sl--soft`} style={{ "--i": index } as CSSProperties} id={`item-${item.id}`} data-ask-row="">
      {badge && (
        <span className={styles.badge}>
          <Icon name={badge === "loved" ? "star" : "local_fire_department"} fill size={16} />
          {badge === "loved" ? "Most loved" : "Most wanted"}
        </span>
      )}
      <h3 className={styles.cardTitle}>
        <button type="button" className={styles.cardLink} onClick={() => openItem(item.id)}>
          {item.title}
        </button>
      </h3>
      <div className={styles.cardFoot}>
        <div className={styles.meta}>
          <TypeChip type={item.type} />
          {item.shipped ? (
            <span title={`Shipped ${item.shipped.long}`}>
              <Icon name="check" size={16} />
              {item.shipped.short}
            </span>
          ) : (
            item.target && (
              <span title={`Expected ${item.target.long}`}>
                <Icon name="calendar_month" size={16} />
                {item.target.short}
              </span>
            )
          )}
        </div>
        <Vote target={{ kind: "item", id: item.id }} title={item.title} votes={item.votes} showVotes={showVotes} size="sm" />
      </div>
    </li>
  );
}
