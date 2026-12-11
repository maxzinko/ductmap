import { Suspense } from "react";
import type { Metadata } from "next";
import { Logo } from "@/components/board/Logo";
import { SignInForm } from "@/components/auth/SignInForm";
import s from "@/components/auth/Auth.module.css";
import Link from "next/link";
import { signInMethods } from "@/lib/server/auth";
import { mode } from "@/lib/server/instance";
import { param, signInGuard, signInInstance } from "./guard";
import { readPending } from "./pending";

export const metadata: Metadata = { title: "Sign in · Ductmap" };

// Better Auth sends GitHub / Google failures back here as ?error=<code>.
const OAUTH_ERRORS: Record<string, string> = {
  signup_disabled: "That account isn’t on this team yet. Ask a teammate to invite you, or sign in with your email.",
  account_not_linked: "That account isn’t linked to anyone here. Sign in with your email instead.",
  unable_to_link_account: "That account isn’t linked to anyone here. Sign in with your email instead.",
  email_not_found: "That provider didn’t share an email address with us. Sign in with your email instead.",
};
const OAUTH_FALLBACK = "That sign-in didn’t finish. Try again, or use your email.";

export default function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  return (
    <Suspense>
      <SignIn searchParams={searchParams} />
    </Suspense>
  );
}

async function SignIn({ searchParams }: Pick<PageProps<"/sign-in">, "searchParams">) {
  const next = await signInGuard(searchParams);
  const sp = await searchParams;
  const error = param(sp, "error");
  const edit = param(sp, "edit") === "1";
  const [methods, inst, pending] = await Promise.all([signInMethods(), signInInstance(), edit ? readPending() : null]);

  return (
    <>
      {inst && (
        <div className={s.inst}>
          <Logo tones={inst.tones} logoUrl={inst.logoUrl} className={s.instLogo} />
          <span>
            <b>{inst.name}’s Ductmap</b>
            <small>{inst.address}</small>
          </span>
        </div>
      )}
      <h1 className={s.h1} tabIndex={-1}>
        Sign in
      </h1>
      <p className={s.lede}>{inst ? `To ${inst.name}’s product map admin. No passwords here.` : "To your product map admin. No passwords here."}</p>
      <div className={s.body}>
        <SignInForm
          methods={methods}
          next={next}
          defaultEmail={pending?.email ?? ""}
          editEmail={edit}
          error={error ? (OAUTH_ERRORS[error] ?? OAUTH_FALLBACK) : ""}
        />
        {mode() === "cloud" ? (
          <>
            <p className={s.alt}>
              New here? <Link href="/start">Start free</Link> and make your page in a few minutes.
            </p>
            <p className={s.legal}>
              By continuing you agree to the <Link href="/terms">Terms</Link> and the <Link href="/privacy">Privacy Policy</Link>.
            </p>
          </>
        ) : (
          <p className={s.alt}>New here? Ask a teammate to invite you.</p>
        )}
      </div>
    </>
  );
}
