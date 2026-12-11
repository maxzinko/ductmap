import type { PostView, StatusView } from "@/lib/view";
import { HashFlash } from "../ui/HashFlash";
import { EmptyArt } from "../ui/Shapes";
import { ChangelogPost } from "./ChangelogPost";
import { ReleaseJumps } from "./ReleaseJumps";
import { SubscribeCard } from "./SubscribeCard";
import styles from "./Changelog.module.css";

/** Every published release, newest first, with subscribe and a jump list beside them. */
export function ChangelogView({ posts, statuses }: { posts: PostView[]; statuses: StatusView[] }) {
  return (
    <section aria-label="Changelog">
      <HashFlash />
      <div className={styles.head}>
        <div>
          <h1>Changelog</h1>
          <p className={styles.lede}>Fresh out of the oven. New stuff, better stuff, fixed stuff.</p>
        </div>
      </div>
      <div className={styles.grid}>
        <div className={styles.releases}>
          {posts.length ? (
            posts.map((p) => <ChangelogPost key={p.id} post={p} statuses={statuses} />)
          ) : (
            <div className={styles.empty} data-tone="violet">
              <EmptyArt />
              <h2>Nothing shipped yet</h2>
              <p>The first release notes land here.</p>
            </div>
          )}
        </div>
        <aside className={styles.rail} aria-label="Stay in the loop">
          <SubscribeCard />
          {posts.length > 0 && <ReleaseJumps posts={posts} />}
        </aside>
      </div>
    </section>
  );
}
