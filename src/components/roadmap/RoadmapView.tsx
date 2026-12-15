"use client";

import { useState } from "react";
import type { ItemView, StatusView } from "@/lib/view";
import { useSuggest } from "../board/Submit";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { Segmented } from "../ui/Segmented";
import { EmptyArt } from "../ui/Shapes";
import { StatusBlock } from "./StatusBlock";
import styles from "./Roadmap.module.css";

type TypeFilter = "all" | "feature" | "bug";

/** Ideas on the left, shipped on the right: one big block per visible status, with an All / Features / Bugs filter. */
export function RoadmapView({
  statuses,
  items,
  showBugs,
  showVotes,
  showFilterCounts,
  changelog,
  requests,
}: {
  statuses: StatusView[];
  items: ItemView[];
  showBugs: boolean;
  showVotes: boolean;
  showFilterCounts: boolean;
  changelog: boolean;
  /** The Requests section is on, so visitors can suggest things. */
  requests: boolean;
}) {
  const [type, setType] = useState<TypeFilter>("all");
  const suggest = useSuggest();
  const shown = items.filter((i) => type === "all" || i.type === type);
  const counts = { all: items.length, feature: items.filter((i) => i.type === "feature").length, bug: items.filter((i) => i.type === "bug").length };
  const options = (
    [
      ["all", "All"],
      ["feature", "Features"],
      ["bug", "Bugs"],
    ] as const
  ).map(([value, label]) => ({ value, label, count: showFilterCounts ? counts[value] : undefined }));

  return (
    <section aria-label="Roadmap">
      <div className={styles.hero}>
        <div>
          <h1>What we’re making</h1>
          <p className={styles.lede}>Ideas on the left, shipped on the right. Vote for what you want next.</p>
        </div>
        {showBugs && items.length > 0 && <Segmented label="Filter by type" options={options} value={type} onChange={setType} className={styles.filter} />}
      </div>

      {!statuses.length ? (
        <div className={styles.empty} data-tone="violet">
          <EmptyArt />
          <h2>The roadmap is taking a nap</h2>
          <p>Nothing is on the public roadmap right now.</p>
        </div>
      ) : !items.length ? (
        // A new board, before the team adds anything: no filter to blame.
        <div className={styles.empty} data-tone="violet">
          <EmptyArt />
          <h2>The roadmap is just getting started</h2>
          <p>{requests ? "Nothing’s on it yet. Got an idea? Be the first to suggest it." : "Nothing’s on it yet. Check back soon."}</p>
          {requests && (
            <div className={styles.row}>
              <Button variant="strong" onClick={() => suggest()}>
                <Icon name="add" />
                Suggest a feature
              </Button>
            </div>
          )}
        </div>
      ) : !shown.length ? (
        <div className={styles.empty} data-tone="green">
          <EmptyArt />
          <h2>{type === "bug" ? "No bugs on the board" : type === "feature" ? "No features on the board" : "Nothing on the board"}. Nice!</h2>
          <p>{requests ? "Try another filter, or tell us what’s missing." : "Try another filter."}</p>
          <div className={styles.row}>
            {type !== "all" && (
              <Button variant="strong" onClick={() => setType("all")}>
                Show everything
              </Button>
            )}
            {requests && (
              <Button variant="soft" onClick={() => suggest()}>
                <Icon name="add" />
                Suggest a feature
              </Button>
            )}
          </div>
        </div>
      ) : (
        // Keyed by the filter, so the cards settle in again when it changes.
        <div key={type} className={styles.panels} data-cols={statuses.length} style={{ ["--cols" as string]: statuses.length }}>
          {statuses.map((status) => (
            <StatusBlock
              key={status.id}
              status={status}
              items={shown.filter((i) => i.statusId === status.id)}
              updated={latestUpdate(items, status.id)}
              showVotes={showVotes}
              changelog={changelog}
            />
          ))}
        </div>
      )}
    </section>
  );
}

/** The newest change in a status (whatever the filter), for "Updated yesterday". */
function latestUpdate(items: ItemView[], statusId: string) {
  let latest: ItemView["updated"] | null = null;
  for (const i of items) if (i.statusId === statusId && (!latest || (i.updated.at ?? i.updated.iso) > (latest.at ?? latest.iso))) latest = i.updated;
  return latest;
}
