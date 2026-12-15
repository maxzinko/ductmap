import { NOTE_TAG, type PostView, type StatusView } from "@/lib/view";
import { Icon } from "../ui/Icon";
import { LocalDate } from "../ui/LocalDate";
import { StatusGlyph } from "../ui/StatusGlyph";
import { OpenItemChip } from "./OpenItemChip";
import { Prose } from "./Prose";
import { ReleaseArt } from "./ReleaseArt";
import styles from "./Changelog.module.css";

/**
 * One release: a tonal card with version, date, title and tags beside big art (shapes, an image, or none), then the
 * story, the tagged notes and the roadmap items it shipped.
 *
 * `preview` is the composer's live preview (prototype 33): the same card, but nothing in it opens or links, and an
 * empty title shows a hint. The card's phone layout follows the width of its column (a container query), so the
 * preview can show the phone card at any window size.
 */
export function ChangelogPost({ post, statuses, preview }: { post: PostView; statuses: StatusView[]; preview?: boolean }) {
  const statusOf = (id: string | null) => statuses.find((s) => s.id === id);
  const titleId = preview ? undefined : `rt-${post.id}`;
  return (
    <div className={styles.relw}>
      <article
        className={styles.rel}
        data-tone={post.tone}
        data-morph=""
        id={preview ? undefined : `entry-${post.id}`}
        aria-labelledby={titleId}
        aria-label={preview ? `Preview: ${post.title || "Untitled post"}` : undefined}
      >
        <div className={styles.relHero}>
          <div className={styles.relTxt}>
            <div className={styles.relMeta}>
              {post.version && <span className={styles.ver}>v{post.version}</span>}
              <time dateTime={post.date.at ?? post.date.iso}>
                <LocalDate date={post.date} show="long" />
              </time>
              <span className={styles.ago} aria-hidden="true">
                ·
              </span>
              <span className={styles.ago}>
                <LocalDate date={post.date} show="ago" />
              </span>
            </div>
            <h2 id={titleId}>{post.title || (preview && <span className={styles.phTitle}>Give it a title</span>)}</h2>
            {post.tags.length > 0 && (
              <div className={styles.tags}>
                {post.tags.map((t) => (
                  <span key={t} className={styles.tag}>
                    <i data-tone={NOTE_TAG[t].tone} />
                    {NOTE_TAG[t].label}
                  </span>
                ))}
              </div>
            )}
          </div>
          {post.art.kind !== "none" && (
            <div className={styles.relArt}>
              <ReleaseArt art={post.art} className={post.art.kind === "image" ? styles.artImg : undefined} />
            </div>
          )}
        </div>
        {(post.prose.length > 0 || post.notes.length > 0 || post.items.length > 0) && (
          <div className={styles.relBody}>
            <Prose blocks={post.prose} className={styles.prose} />
            {post.notes.length > 0 && (
              <ul className={styles.notes}>
                {post.notes.map((n, k) => (
                  <li key={k}>
                    {n.tag ? (
                      <span className={styles.ntag} data-tone={NOTE_TAG[n.tag].tone}>
                        {NOTE_TAG[n.tag].label}
                      </span>
                    ) : (
                      <span />
                    )}
                    <span>{n.text}</span>
                  </li>
                ))}
              </ul>
            )}
            {post.items.length > 0 && (
              <div className={styles.links}>
                <span className={styles.k}>From the roadmap</span>
                {post.items.map((i) => {
                  const status = statusOf(i.statusId);
                  if (status && !preview) return <OpenItemChip key={i.id} id={i.id} title={i.title} status={status} />;
                  return (
                    <span key={i.id} className={styles.plainChip} data-tone={status?.tone ?? "gray"}>
                      <StatusGlyph kind={status?.kind ?? "done"} />
                      <span>{i.title}</span>
                      {preview && status && <Icon name="arrow_forward" size={16} className={styles.chipArr} />}
                    </span>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </article>
    </div>
  );
}
