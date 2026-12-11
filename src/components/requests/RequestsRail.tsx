import Link from "next/link";
import { REQUEST_STATUS, type PostView, type RequestStatus } from "@/lib/view";
import { Icon } from "../ui/Icon";
import { Deco } from "../ui/Shapes";
import { RequestGlyph } from "../ui/StatusGlyph";
import styles from "./Requests.module.css";

/** Beside the list: what each request status means, and the latest release. */
export function RequestsRail({ latest }: { latest: PostView | null }) {
  return (
    <aside className={styles.rail} aria-label="About requests">
      <div className={styles.railCard}>
        <h2>What happens next</h2>
        <ul className={styles.how}>
          {(Object.keys(REQUEST_STATUS) as RequestStatus[]).map((k) => (
            <li key={k}>
              <span className={styles.mini} data-tone={REQUEST_STATUS[k].tone} aria-hidden="true">
                <RequestGlyph status={k} size={18} />
              </span>
              <div>
                <b>{REQUEST_STATUS[k].label}</b>
                <span>{REQUEST_STATUS[k].note}</span>
              </div>
            </li>
          ))}
        </ul>
      </div>
      {latest && (
        <Link className={`${styles.latest} sl`} href={`/changelog#entry-${latest.id}`} data-tone={latest.tone} data-morph="">
          <Deco shape={["cookie12", "burst12"]} className={styles.miniDeco} />
          <div className={styles.k}>Just shipped{latest.version ? ` · v${latest.version}` : ""}</div>
          <div className={styles.t}>{latest.title}</div>
          <div className={styles.go}>
            See what’s new
            <Icon name="arrow_forward" size={18} />
          </div>
        </Link>
      )}
    </aside>
  );
}
