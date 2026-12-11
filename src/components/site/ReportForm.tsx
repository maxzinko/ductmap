"use client";

import { useActionState } from "react";
import { sendReport, type ReportState } from "@/app/(site)/report/actions";
import { Spinner } from "@/components/auth/Spinner";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { TextArea, TextField } from "@/components/ui/TextField";
import { REPORT_REASONS } from "@/lib/report";
import r from "./Report.module.css";

/** The /report form: the page's address (filled in from a board's footer), what's wrong, and optional details and email. */
export function ReportForm({ board }: { board: string }) {
  const [state, send, pending] = useActionState<ReportState, FormData>(sendReport, null);

  if (state?.sent) {
    return (
      <div className={r.done} role="status">
        <Icon name="check_circle" fill />
        <div>
          <h2>Thanks, we got it</h2>
          <p>We read every report and take down pages that break our Terms. The board’s owner isn’t told who sent it.</p>
        </div>
      </div>
    );
  }

  const v = state?.values;
  const field = state?.field;
  return (
    <form className={r.form} action={send}>
      <TextField
        className={r.field}
        label="Page address"
        name="url"
        type="text"
        inputMode="url"
        autoComplete="off"
        required
        maxLength={500}
        defaultValue={v?.url ?? board}
        aria-invalid={field === "url" || undefined}
      />
      <fieldset className={r.reasons} aria-invalid={field === "reason" || undefined}>
        <legend>What’s wrong with it?</legend>
        {REPORT_REASONS.map((x) => (
          <label key={x.value} className={r.rad}>
            <input type="radio" name="reason" value={x.value} required defaultChecked={v?.reason === x.value} />
            <span>
              <b>{x.label}</b>
              <small>{x.sub}</small>
            </span>
          </label>
        ))}
      </fieldset>
      <TextArea className={r.field} label="Details (optional)" name="details" maxLength={2000} defaultValue={v?.details ?? ""} aria-invalid={field === "details" || undefined} />
      <TextField
        className={r.field}
        label="Your email (optional)"
        name="email"
        type="email"
        autoComplete="email"
        maxLength={254}
        defaultValue={v?.email ?? ""}
        aria-invalid={field === "email" || undefined}
      />
      <p className={r.hint}>Only if you’d like a reply. We use it for nothing else.</p>
      {/* People never see this one; bots that fill in every field do. */}
      <input className={r.trap} name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" />
      {state?.error && (
        <p className={r.error} role="alert">
          <Icon name="error" fill />
          {state.error}
        </p>
      )}
      <div className={r.actions}>
        <Button type="submit" variant="filled" size="lg" disabled={pending} aria-busy={pending || undefined}>
          {pending ? <Spinner /> : <Icon name="send" />}
          Send report
        </Button>
      </div>
    </form>
  );
}
