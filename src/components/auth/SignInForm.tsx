"use client";

import { useState, useTransition, type ReactNode } from "react";
import { signInWith, type LinkState } from "@/app/sign-in/actions";
import { buttonClass } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { LinkForm } from "./LinkForm";
import { Spinner } from "./Spinner";
import s from "./Auth.module.css";

type Provider = "github" | "google";

const LABEL: Record<Provider, string> = { github: "GitHub", google: "Google" };

const MARK: Record<Provider, ReactNode> = {
  github: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M12 2a10 10 0 0 0-3.16 19.49c.5.09.68-.22.68-.48v-1.7c-2.78.6-3.37-1.34-3.37-1.34-.45-1.16-1.11-1.47-1.11-1.47-.91-.62.07-.61.07-.61 1 .07 1.53 1.03 1.53 1.03.9 1.52 2.34 1.08 2.91.83.09-.65.35-1.08.63-1.33-2.22-.25-4.55-1.11-4.55-4.94 0-1.09.39-1.98 1.03-2.68-.1-.25-.45-1.27.1-2.65 0 0 .84-.27 2.75 1.02a9.5 9.5 0 0 1 5 0c1.91-1.3 2.75-1.02 2.75-1.02.55 1.38.2 2.4.1 2.65.64.7 1.03 1.59 1.03 2.68 0 3.84-2.34 4.68-4.57 4.93.36.31.68.92.68 1.85v2.75c0 .27.18.58.69.48A10 10 0 0 0 12 2z"
      />
    </svg>
  ),
  google: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M21.6 12.23c0-.68-.06-1.36-.18-2.02H12v3.83h5.39a4.6 4.6 0 0 1-2 3.02v2.5h3.23c1.9-1.75 2.98-4.32 2.98-7.33z" />
      <path fill="#34A853" d="M12 22c2.7 0 4.96-.9 6.62-2.43l-3.23-2.5c-.9.6-2.04.96-3.39.96-2.6 0-4.81-1.76-5.6-4.12H3.07v2.58A10 10 0 0 0 12 22z" />
      <path fill="#FBBC05" d="M6.4 13.9a6 6 0 0 1 0-3.8V7.52H3.07a10 10 0 0 0 0 8.96z" />
      <path fill="#EA4335" d="M12 5.98c1.47 0 2.79.5 3.83 1.5l2.86-2.87A9.6 9.6 0 0 0 12 2 10 10 0 0 0 3.07 7.52L6.4 10.1C7.19 7.74 9.4 5.98 12 5.98z" />
    </svg>
  ),
};

/**
 * The ways in: the providers this server has set up (GitHub, Google), then email. No passwords. A provider button
 * spins while it hands over to the provider; everything else waits.
 *
 * /start reuses it with its own email action (`link`), and `back` for where a failed GitHub or Google sign-in returns.
 */
export function SignInForm({
  methods,
  next,
  defaultEmail,
  editEmail,
  error,
  back,
  link,
  label = "Work email",
  submit = "Email me a sign-in link",
  order = ["google", "github"],
}: {
  methods: { github: boolean; google: boolean };
  next: string;
  defaultEmail: string;
  editEmail: boolean;
  error: string;
  back?: string;
  link?: {
    action: (prev: LinkState, form: FormData) => Promise<LinkState>;
    hidden?: Record<string, string>;
    help?: string;
    onSent: (email: string, sentAt: number) => void;
  };
  label?: string;
  submit?: string;
  order?: Provider[];
}) {
  const [busy, setBusy] = useState<Provider | null>(null);
  const [message, setMessage] = useState(error);
  const [, start] = useTransition();
  const providers = order.filter((p) => methods[p]);

  function go(p: Provider) {
    setBusy(p);
    setMessage("");
    start(async () => {
      const r = await signInWith(p, next, back);
      // Only an error comes back; success navigates away to the provider.
      setBusy(null);
      setMessage(r.error);
    });
  }

  return (
    <>
      {message && (
        <p className={s.banner} role="alert">
          <Icon name="error" />
          <span>{message}</span>
        </p>
      )}
      {providers.length > 0 && (
        <>
          <div className={s.methods}>
            {providers.map((p) => (
              <button
                key={p}
                type="button"
                className={buttonClass("outlined", "md", s.method)}
                disabled={!!busy}
                aria-busy={busy === p || undefined}
                onClick={() => go(p)}
              >
                <span className={s.mk}>{busy === p ? <Spinner /> : MARK[p]}</span>
                {busy === p ? `Connecting to ${LABEL[p]}…` : `Continue with ${LABEL[p]}`}
              </button>
            ))}
          </div>
          <div className={s.or}>or use your email</div>
        </>
      )}
      <LinkForm
        id="email"
        label={label}
        help={link?.help ?? "We’ll email you a link that signs you in."}
        submit={submit}
        next={next}
        defaultEmail={defaultEmail}
        select={editEmail}
        disabled={!!busy}
        action={link?.action}
        hidden={link?.hidden}
        onSent={link?.onSent}
      />
    </>
  );
}
