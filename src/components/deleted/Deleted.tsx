import Link from "next/link";
import { signOut } from "@/app/sign-in/actions";
import { AuthShell } from "@/components/auth/AuthShell";
import { ShapeBadge } from "@/components/auth/ShapeBadge";
import a from "@/components/auth/Auth.module.css";
import { buttonClass, type ButtonVariant } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import type { DeletedBoard } from "@/lib/deleted-board";
import s from "./Deleted.module.css";

/**
 * "Board deleted" (the cloud, after Settings → Data → Delete): which board went, what that means, and where to go
 * next. It sits in the sign-in frame: the confirmation where the form would be, the art panel beside it.
 */
export type DeletedView = {
  board: DeletedBoard;
  /** Boards the person is still on (they stay signed in). */
  others: number;
  signedIn: boolean;
  /** Ductmap's own address, for "Back to ductmap.com". */
  site: string;
};

/** What deleting it meant: the link, the custom domain, the subscription. Only what `deleteBoard` did. */
function Facts({ board }: { board: DeletedBoard }) {
  return (
    <ul className={s.facts}>
      <li>
        <Icon name="link_off" />
        <span>
          <b>{board.host}</b> no longer works.
        </span>
      </li>
      {board.domain && (
        <li>
          <Icon name="language" />
          <span>
            <b>{board.domain}</b> is disconnected. You can delete its DNS records.
          </span>
        </li>
      )}
      {board.pro && (
        <li>
          <Icon name="credit_card" />
          <span>We’re cancelling its subscription, so it won’t renew.</span>
        </li>
      )}
    </ul>
  );
}

/** Where to go next: your other boards, a new board, or Ductmap's home page. */
function Actions({ view }: { view: DeletedView }) {
  const more = view.others > 0;
  const btn = (variant: ButtonVariant) => buttonClass(variant, "lg", s.block);
  return (
    <div className={s.acts}>
      {more && (
        <Link className={btn("filled")} href="/admin">
          <Icon name="view_kanban" />
          Go to your boards
        </Link>
      )}
      <Link className={btn(more ? "tonal" : "filled")} href="/start">
        <Icon name="add" />
        Make a new board
      </Link>
      <Link className={btn(more ? "text" : "tonal")} href="/">
        <Icon name="home" />
        Back to {view.site}
      </Link>
    </div>
  );
}

/** With no board left you're still signed in (a new board needs no sign-up); this is the way out. */
function SignOut({ view }: { view: DeletedView }) {
  if (!view.signedIn || view.others > 0) return null;
  return (
    <form action={signOut} className={s.out}>
      <button type="submit" className={buttonClass("text", "sm")}>
        <Icon name="logout" />
        Sign out
      </button>
    </form>
  );
}

export function Deleted({ view }: { view: DeletedView }) {
  return (
    <AuthShell>
      <div className={a.art}>
        <ShapeBadge shape={["cookie7", "cookie9"]} icon="delete_forever" tone="violet" />
      </div>
      <h1 className={a.h1} tabIndex={-1}>
        {view.board.name}’s board is deleted
      </h1>
      <p className={a.lede}>Its roadmap, requests, votes and changelog are gone for good.</p>
      <Facts board={view.board} />
      <Actions view={view} />
      <SignOut view={view} />
    </AuthShell>
  );
}
