"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { requestLink, type LinkState } from "@/app/sign-in/actions";
import { buttonClass } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { EMAIL_RE, EmailField } from "./EmailField";
import { Spinner } from "./Spinner";
import s from "./Auth.module.css";

/**
 * Email → "check your email". Used by sign-in and the expired-link page. Works without JavaScript too (a plain form
 * post to the server action). An error clears as soon as the address looks right.
 *
 * Another page can post to its own `action` (same answer shape) and stay put: an answer with `sentAt` calls `onSent`.
 */
export function LinkForm({
  id,
  label,
  help,
  submit,
  next,
  defaultEmail = "",
  select = false,
  disabled = false,
  action: send = requestLink,
  hidden,
  onSent,
}: {
  id: string;
  label: string;
  help?: string;
  submit: string;
  next: string;
  defaultEmail?: string;
  select?: boolean;
  disabled?: boolean;
  action?: (prev: LinkState, form: FormData) => Promise<LinkState>;
  /** More fields to post along, e.g. the draft on /start. */
  hidden?: Record<string, string>;
  onSent?: (email: string, sentAt: number) => void;
}) {
  const [state, action, pending] = useActionState<LinkState, FormData>(send, null);
  const [email, setEmail] = useState(defaultEmail);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);

  // A new answer from the server: show its error and put the cursor back in the field.
  const [seen, setSeen] = useState<LinkState>(null);
  if (state !== seen) {
    setSeen(state);
    setError(state?.error ?? "");
  }
  useEffect(() => {
    if (state?.sentAt) onSent?.(state.email, state.sentAt);
    // only for a new answer
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);
  useEffect(() => {
    if (state?.error) input.current?.focus();
  }, [state]);

  useEffect(() => {
    if (!select) return;
    input.current?.focus();
    input.current?.select();
  }, [select]);

  return (
    <form action={action} noValidate>
      <input type="hidden" name="next" value={next} />
      {Object.entries(hidden ?? {}).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <EmailField
        ref={input}
        id={id}
        label={label}
        value={email}
        onChange={(v) => {
          setEmail(v);
          if (error && EMAIL_RE.test(v.trim())) setError("");
        }}
        error={error}
        help={help}
        disabled={disabled}
      />
      <button type="submit" className={buttonClass("filled", "lg", s.block)} disabled={disabled || pending}>
        {pending ? <Spinner /> : <Icon name="mail" />}
        {submit}
      </button>
    </form>
  );
}
