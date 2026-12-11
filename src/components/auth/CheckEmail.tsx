"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition, type ReactNode } from "react";
import { resend } from "@/app/sign-in/actions";
import { buttonClass } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { nextQuery } from "@/lib/safe-next";
import { ShapeBadge } from "./ShapeBadge";
import { useSnackbar } from "./Snackbar";
import { cooldownText, useCooldown } from "./useCooldown";
import s from "./Auth.module.css";

/**
 * After asking for a link: where it went, a shortcut to the inbox, the code instead, and "send it again".
 * `inline` keeps it on the page that asked (the account step of /start): its own heading, and "use a code" and
 * "wrong address" call back instead of moving to the sign-in pages.
 */
export function CheckEmail({
  email,
  subject,
  minutes,
  wait,
  next,
  inline,
}: {
  email: string;
  subject: string;
  minutes: number;
  wait: number;
  next: string;
  inline?: { head: ReactNode; onCode: () => void; onEdit: () => void };
}) {
  const router = useRouter();
  const { left, start } = useCooldown(wait);
  const [sending, startSend] = useTransition();
  const snack = useSnackbar();
  const q = nextQuery(next);
  const gmail = /@(gmail|googlemail)\./i.test(email);
  const outlook = /@(outlook|hotmail|live)\./i.test(email);

  function again() {
    startSend(async () => {
      const r = await resend(next);
      if (r.ok) {
        start(30);
        snack.show(`Sent a new link to ${email}.`);
      } else if ("wait" in r) start(r.wait);
      else if (inline) inline.onEdit();
      else router.push(`/sign-in${q}`);
    });
  }

  return (
    <>
      {inline?.head ?? (
        <>
          <h1 className={s.h1} tabIndex={-1}>
            Check your email
          </h1>
          <p className={s.lede}>Open the link we sent and you’re in. It works for {minutes} minutes.</p>
        </>
      )}
      <div className={s.inbox} data-morph="">
        <ShapeBadge shape={["cookie9", "flower"]} icon="mark_email_read" tone="violet" />
        <p>
          Sent to <b>{email}</b>
          <br />
          From Ductmap, subject “{subject}”. Not there? Check spam.
        </p>
      </div>
      <div className={s.inboxActs}>
        {gmail && (
          <a className={buttonClass("filled", "lg")} href="https://mail.google.com/" target="_blank" rel="noopener noreferrer">
            <Icon name="open_in_new" />
            Open Gmail
          </a>
        )}
        {outlook && (
          <a className={buttonClass("filled", "lg")} href="https://outlook.live.com/" target="_blank" rel="noopener noreferrer">
            <Icon name="open_in_new" />
            Open Outlook
          </a>
        )}
        {inline ? (
          <button type="button" className={buttonClass(gmail || outlook ? "tonal" : "filled", "lg")} onClick={inline.onCode}>
            <Icon name="pin" />
            Use a code instead
          </button>
        ) : (
          <Link className={buttonClass(gmail || outlook ? "tonal" : "filled", "lg")} href={`/sign-in/code${q}`}>
            <Icon name="pin" />
            Use a code instead
          </Link>
        )}
      </div>
      <div className={s.resend}>
        {inline ? (
          <button type="button" className={buttonClass("text")} onClick={inline.onEdit}>
            <Icon name="arrow_back" />
            Wrong address?
          </button>
        ) : (
          <Link className={buttonClass("text")} href={`/sign-in?edit=1${q ? `&${q.slice(1)}` : ""}`}>
            <Icon name="arrow_back" />
            Wrong address?
          </Link>
        )}
        <button type="button" className={buttonClass("text")} disabled={left > 0 || sending} onClick={again}>
          <Icon name="refresh" />
          <span>{cooldownText(left)}</span>
        </button>
      </div>
      {snack.node}
    </>
  );
}
