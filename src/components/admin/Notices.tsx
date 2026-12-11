import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { CONTACT_EMAIL } from "@/components/site/links";
import { Icon } from "@/components/ui/Icon";
import type { AdminScope } from "@/lib/server/admin";
import { mode } from "@/lib/server/instance";
import { VerifyButton } from "./VerifyButton";
import s from "./Notices.module.css";

/**
 * Lines above every admin screen about the board as a whole (cloud):
 * - the operator suspended it (scripts/suspend-board.mts): its pages are down and it emails no visitors, but the team can
 *   still work in the admin and export everything from Settings → Data;
 * - the owner's email isn't verified (a GitHub account whose address GitHub hasn't checked): the board stays out of
 *   search engines until it is, and one email link fixes that.
 */
export async function AdminNotices({ scope }: { scope: AdminScope }) {
  if (scope.board.suspendedAt) {
    return (
      <div className={s.bar}>
        <div className={`${s.notice} ${s.stop}`} role="status">
          <Icon name="visibility_off" />
          <p>
            <b>This board is suspended</b> after a report that it breaks our Terms. Its public pages are offline and it emails no visitors. You can still
            export everything from Settings → Data. To talk about it, write to <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
          </p>
        </div>
      </div>
    );
  }
  if (mode() !== "cloud" || scope.role !== "owner") return null;
  const me = await db.query.users.findFirst({
    columns: { emailVerified: true },
    where: eq(schema.users.id, scope.user.id),
  });
  if (!me || me.emailVerified) return null;
  return (
    <div className={s.bar}>
      <div className={s.notice} role="status">
        <Icon name="mark_email_read" />
        <p>
          <b>Confirm your email to let search engines in.</b> Your page is live, but Google and others won’t list it until you’ve confirmed {scope.user.email}.
        </p>
        <VerifyButton />
      </div>
    </div>
  );
}
