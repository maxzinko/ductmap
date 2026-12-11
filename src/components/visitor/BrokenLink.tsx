import Link from "next/link";
import { buttonClass } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { Deco, ShapeIcon } from "../ui/Shapes";
import styles from "./Pages.module.css";

/** An email link whose token is wrong, cut short, or for someone whose data was deleted. */
export function BrokenLink({ boardName }: { boardName: string }) {
  return (
    <section className={styles.card} data-tone="amber" data-morph="">
      <Deco shape={["cookie7", "cookie9"]} className={styles.deco} />
      <span className={styles.shp} data-tone="amber" data-morph="" aria-hidden="true">
        <ShapeIcon shape={["cookie7", "cookie9"]} />
        <Icon name="link_off" fill />
      </span>
      <h1>This link doesn’t work</h1>
      <p className={styles.lede}>
        It may be cut short (some mail apps break long links), or it belongs to an address whose data was deleted. The link at the bottom of
        any newer email from {boardName} will work.
      </p>
      <div className={styles.acts}>
        <Link className={buttonClass("filled")} href="/">
          Back to {boardName}’s roadmap
        </Link>
      </div>
    </section>
  );
}
