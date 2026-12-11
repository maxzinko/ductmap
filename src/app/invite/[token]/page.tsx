import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Avatar } from "@/components/admin/Avatar";
import { InviteAccept } from "@/components/auth/InviteAccept";
import { ShapeBadge } from "@/components/auth/ShapeBadge";
import s from "@/components/auth/Auth.module.css";
import v from "@/components/auth/Invite.module.css";
import { Logo } from "@/components/board/Logo";
import { buttonClass } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { INVITE_DAYS } from "@/components/admin/settings/model";
import { inviteByToken } from "@/lib/server/admin-settings";
import { currentUser } from "@/lib/server/session";

export const metadata: Metadata = { title: "You’re invited · Ductmap", robots: { index: false } };

const ROLE = {
  owner: { name: "the Owner", icon: "shield_person", say: "Everything, plus billing and deleting the board." },
  admin: { name: "an Admin", icon: "shield_person", say: "Everything except billing and deleting the board." },
  editor: { name: "an Editor", icon: "edit", say: "Triage requests, edit the roadmap, write the changelog." },
} as const;

const ROLE_WORD = { owner: "Owner", admin: "Admin", editor: "Editor" } as const;

/**
 * A teammate invite (prototypes/38-auth.html#invite, #invite/expired). The link in the email proves the address,
 * so "Join" signs the person in straight away and opens the admin. Expired after 7 days; used once.
 */
export default function InvitePage({ params }: PageProps<"/invite/[token]">) {
  return (
    <Suspense>
      <Invite params={params} />
    </Suspense>
  );
}

async function Invite({ params }: Pick<PageProps<"/invite/[token]">, "params">) {
  await connection(); // the expiry depends on the clock
  const { token } = await params;
  const [inv, me] = await Promise.all([inviteByToken(token), currentUser()]);

  if (!inv || inv.acceptedAt) {
    return (
      <>
        <div className={s.art}>
          <ShapeBadge shape={["cookie7", "cookie9"]} icon="link_off" tone="gray" />
        </div>
        <h1 className={s.h1} tabIndex={-1}>
          {inv ? "This invite was already used" : "This invite link doesn’t work"}
        </h1>
        <p className={s.lede}>
          {inv
            ? `Invites work once. If you joined ${inv.board.name}’s team with it, sign in as ${inv.email}.`
            : "It may have been cancelled, or the link got cut off in the email. Ask whoever invited you for a new one."}
        </p>
        <div className={s.body}>
          <Link className={buttonClass("filled", "lg", s.block)} href={me ? "/admin" : "/sign-in"}>
            {me ? "Open the admin" : "Sign in"}
            <Icon name="arrow_forward" />
          </Link>
        </div>
      </>
    );
  }

  const by = inv.by;
  const first = by?.name.split(/\s+/)[0] ?? "Your teammate";
  if (inv.expired) {
    return (
      <>
        <div className={s.art}>
          <ShapeBadge shape={["cookie7", "cookie9"]} icon="timer_off" tone="gray" />
        </div>
        <h1 className={s.h1} tabIndex={-1}>
          This invite has expired
        </h1>
        <p className={s.lede}>
          {by ? `${by.name} invited you` : "You were invited"} to {inv.board.name}’s Ductmap, but invites only work for {INVITE_DAYS} days. Ask{" "}
          {by ? first : "them"} for a fresh one: it takes two clicks in Settings → Team.
        </p>
        <div className={s.body}>
          <div className={v.acts}>
            {by && (
              <a className={buttonClass("filled", "lg")} href={`mailto:${by.email}?subject=${encodeURIComponent("New Ductmap invite?")}`}>
                <Icon name="mail" />
                Email {first}
              </a>
            )}
            <Link className={buttonClass("tonal", "lg")} href="/sign-in">
              Already on the team? Sign in
            </Link>
          </div>
        </div>
      </>
    );
  }

  const role = ROLE[inv.role];
  return (
    <>
      <div className={v.who}>
        <Logo tones={inv.board.tones} logoUrl={inv.board.logoUrl} className={v.logo} />
        {by && <Avatar name={by.name} size={40} className={v.av} />}
      </div>
      <h1 className={s.h1} tabIndex={-1}>
        {first} invited you to {inv.board.name}’s Ductmap
      </h1>
      <p className={s.lede}>
        {by ? (
          <>
            <b>{by.name}</b>
            {by.role ? ` (${ROLE_WORD[by.role]})` : ""} would like your help
          </>
        ) : (
          "You’re invited to help"
        )}{" "}
        running {inv.board.name}’s public roadmap, requests and changelog.
      </p>
      <div className={v.role} data-tone="violet">
        <span className={v.ic}>
          <Icon name={role.icon} fill />
        </span>
        <span>
          <b>You’ll join as {role.name}</b>
          <small>{role.say}</small>
        </span>
      </div>
      <p className={v.for}>
        Sent to <b>{inv.email}</b>. Expires {inv.expiresIn}.
      </p>
      <div className={s.body}>
        <InviteAccept
          token={token}
          board={inv.board.name}
          askName={!inv.hasAccount}
          other={me && me.email.toLowerCase() !== inv.email.toLowerCase() ? me.email : null}
        />
      </div>
    </>
  );
}
