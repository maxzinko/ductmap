import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { LinkForm } from "@/components/auth/LinkForm";
import { ShapeBadge } from "@/components/auth/ShapeBadge";
import s from "@/components/auth/Auth.module.css";
import { nextQuery } from "@/lib/safe-next";
import { LINK_MINUTES } from "@/lib/server/auth";
import { signInGuard } from "../guard";
import { readPending } from "../pending";

export const metadata: Metadata = { title: "Link expired · Ductmap" };

/**
 * Where a sign-in link lands when it can't sign you in: it ran out, or it was used already (Better Auth sends both
 * here as ?error=INVALID_TOKEN). Get a fresh one.
 */
export default function ExpiredPage({ searchParams }: PageProps<"/sign-in/expired">) {
  return (
    <Suspense>
      <Expired searchParams={searchParams} />
    </Suspense>
  );
}

async function Expired({ searchParams }: Pick<PageProps<"/sign-in/expired">, "searchParams">) {
  const next = await signInGuard(searchParams);
  const pending = await readPending();
  return (
    <>
      <div className={s.art}>
        <ShapeBadge shape={["cookie7", "cookie9"]} icon="timer_off" tone="amber" />
      </div>
      <h1 className={s.h1} tabIndex={-1}>
        This link has expired
      </h1>
      <p className={s.lede}>
        Sign-in links work once, for {LINK_MINUTES} minutes. This one’s past it. Get a fresh one; it lands in a few seconds.
      </p>
      <div className={s.body}>
        <LinkForm id="email" label="Email" submit="Send me a new link" next={next} defaultEmail={pending?.email ?? ""} />
        <p className={s.alt}>
          <Link href={`/sign-in${nextQuery(next)}`}>Sign in another way</Link>
        </p>
      </div>
    </>
  );
}
