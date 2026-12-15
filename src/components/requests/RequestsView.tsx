"use client";

import { useState } from "react";
import { localDay, longDate, relative, shortDate } from "@/lib/format";
import type { PostView, RequestView } from "@/lib/view";
import { useVisitor } from "../visitor/VisitorProvider";
import { useSuggest } from "../board/Submit";
import { SuggestButton } from "../board/SuggestButton";
import { useDetail } from "../detail/DetailProvider";
import { Button } from "../ui/Button";
import { HashFlash } from "../ui/HashFlash";
import { Icon } from "../ui/Icon";
import { Segmented } from "../ui/Segmented";
import { EmptyArt, ShapeArt } from "../ui/Shapes";
import { MostWanted } from "./MostWanted";
import { RequestRow } from "./RequestRow";
import { RequestsRail } from "./RequestsRail";
import styles from "./Requests.module.css";

type Sort = "top" | "new";

/** Feature requests: the three most wanted, then the rest with sort and search, and a rail about what happens next. */
export function RequestsView({ requests, latest }: { requests: RequestView[]; latest: PostView | null }) {
  const [sort, setSort] = useState<Sort>("top");
  const [query, setQuery] = useState("");
  const suggest = useSuggest();
  const { data } = useDetail();
  const q = query.trim().toLowerCase();

  const featured = q
    ? []
    : requests
        .filter((r) => r.status === "open" || r.status === "review")
        .sort((a, b) => b.votes - a.votes)
        .slice(0, 3);
  const list = requests
    .filter((r) => !featured.includes(r))
    .filter((r) => !q || `${r.title} ${r.description}`.toLowerCase().includes(q))
    .sort((a, b) => (sort === "new" ? (b.created.at ?? b.created.iso).localeCompare(a.created.at ?? a.created.iso) : b.votes - a.votes));
  const mine = useMine(requests).filter(({ request: r }) => !q || `${r.title} ${r.description}`.toLowerCase().includes(q));

  return (
    <section aria-label="Requests">
      <HashFlash />
      <div className={styles.hero} data-tone="pink" data-morph="">
        <div>
          <h1>Got an idea?</h1>
          <p>Post it, vote on others, watch it climb. We read every single one.</p>
          <SuggestButton variant="strong" size="lg" />
        </div>
        <ShapeArt variant={1} className={styles.heroArt} />
      </div>

      <div className={styles.grid}>
        <div>
          {featured.length > 0 && <MostWanted requests={featured} showVotes={data.showVotes} />}
          {!(q && !list.length && !mine.length) && (
            <h2 className={styles.listH}>
              {q ? (
                <>
                  {list.length + mine.length === 1 ? "1 match" : `${list.length + mine.length} matches`} <span className={styles.q}>for “{query.trim()}”</span>
                </>
              ) : (
                "More requests"
              )}
            </h2>
          )}
          <div className={styles.tools}>
            <Segmented
              label="Sort requests"
              options={[
                { value: "top", label: "Top" },
                { value: "new", label: "New" },
              ]}
              value={sort}
              onChange={setSort}
              className={styles.sort}
            />
            <label className={styles.search}>
              <span className="sr">Search requests</span>
              <Icon name="search" />
              <input type="search" placeholder="Search requests" autoComplete="off" value={query} onChange={(e) => setQuery(e.target.value)} />
              {query && (
                <button type="button" className={`${styles.clear} sl`} aria-label="Clear search" onClick={() => setQuery("")}>
                  <Icon name="close" />
                </button>
              )}
            </label>
          </div>
          {list.length || mine.length ? (
            <ul className={styles.list}>
              {mine.map(({ request, waiting }) => (
                <RequestRow key={request.id} request={request} mine={waiting ? "waiting" : "posted"} />
              ))}
              {list.map((r) => (
                <RequestRow key={r.id} request={r} />
              ))}
            </ul>
          ) : q ? (
            <div className={styles.empty} data-tone="amber">
              <EmptyArt />
              <h2>No one’s asked for “{query.trim()}” yet</h2>
              <p>Lucky you. Be the first!</p>
              <div className={styles.row}>
                <Button variant="strong" onClick={() => suggest(query.trim())}>
                  <Icon name="add" />
                  Suggest it
                </Button>
                <Button variant="soft" onClick={() => setQuery("")}>
                  Clear search
                </Button>
              </div>
            </div>
          ) : (
            !featured.length && (
              <div className={styles.empty} data-tone="amber">
                <EmptyArt />
                <h2>No requests yet</h2>
                <p>Be the first to suggest something.</p>
              </div>
            )
          )}
        </div>
        <RequestsRail latest={latest} />
      </div>
    </section>
  );
}

/**
 * This visitor's own requests the cached page doesn't show: just posted (until the page catches up), or waiting for
 * the team's approval (only their author ever sees those). They go first in the list.
 */
function useMine(requests: RequestView[]) {
  const { posted, status } = useVisitor();
  const [today] = useState(() => localDay(new Date()));
  const shown = new Set(requests.map((r) => r.id));
  const waiting = new Set(status.waiting.map((w) => w.id));
  const all = [...posted, ...status.waiting.filter((w) => !posted.some((p) => p.id === w.id)).map((w) => ({ ...w, pending: true }))];
  return all
    .filter((p) => !shown.has(p.id))
    .map((p) => {
      const day = localDay(new Date(p.created));
      return {
        waiting: p.pending || waiting.has(p.id),
        request: {
          id: p.id,
          title: p.title,
          description: p.description,
          status: "open",
          author: "You",
          itemId: null,
          votes: 1,
          created: { iso: day, short: shortDate(day), long: longDate(day), ago: relative(day, today), at: p.created },
          reply: null,
          declineReason: null,
        } satisfies RequestView,
      };
    });
}
