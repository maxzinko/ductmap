"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { acceptInvite } from "@/app/invite/[token]/actions";
import { buttonClass } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Spinner } from "./Spinner";
import s from "./Auth.module.css";
import v from "./Invite.module.css";

/**
 * "Join the team" on an invite: asks for a name when the person has no account yet, accepts the invite (which signs
 * them in as the invited address) and opens the admin.
 */
export function InviteAccept({ token, board, askName, other }: { token: string; board: string; askName: boolean; other: string | null }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  return (
    <form
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        const res = await acceptInvite(token, name);
        if (res.ok) {
          // The action set the session cookie, so the admin renders signed in.
          router.replace("/admin");
          return;
        }
        setBusy(false);
        setError(res.error);
      }}
    >
      {askName && (
        <div className={v.field}>
          <label className={s.tf}>
            <input id="invName" placeholder=" " autoComplete="name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} disabled={busy} aria-describedby="invNameSup" />
            <span className={s.tfL}>Your name (optional)</span>
          </label>
          <div className={s.sup} id="invNameSup">
            Your team sees it next to what you do.
          </div>
        </div>
      )}
      {other && (
        <p className={v.other}>
          <Icon name="info" />
          <span>
            You’re signed in as <b>{other}</b>. Joining signs you in as the invited address instead.
          </span>
        </p>
      )}
      <button type="submit" className={buttonClass("filled", "lg", s.block)} disabled={busy} aria-busy={busy || undefined}>
        {busy ? <Spinner /> : <Icon name="group_add" />}
        Join {board}’s team
      </button>
      <p className={`${s.sup} ${error ? s.supErr : ""}`} role={error ? "alert" : undefined}>
        {error || "No password needed: this link is your sign-in."}
      </p>
    </form>
  );
}
