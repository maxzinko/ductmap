"use client";

import type { PostView } from "@/lib/view";
import { flashWhenReady } from "../ui/flash";
import { LocalDate } from "../ui/LocalDate";
import styles from "./Changelog.module.css";

/** The rail's list of releases: jump to one and it flashes. */
export function ReleaseJumps({ posts }: { posts: PostView[] }) {
  return (
    <div className={`${styles.railCard} ${styles.jumps}`}>
      <h2>Releases</h2>
      <ul className={styles.jump}>
        {posts.map((p) => (
          <li key={p.id}>
            <a
              href={`#entry-${p.id}`}
              className="sl"
              data-tone={p.tone}
              onClick={(e) => {
                e.preventDefault();
                window.history.replaceState(null, "", `#entry-${p.id}`);
                flashWhenReady(`entry-${p.id}`, { scroll: true });
              }}
            >
              <i aria-hidden="true" />
              <span>
                {p.version ? `v${p.version} · ` : ""}
                {p.title}
              </span>
              <time dateTime={p.date.at ?? p.date.iso}>
                <LocalDate date={p.date} show="short" />
              </time>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
