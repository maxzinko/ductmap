import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { CheckEmail } from "@/components/auth/CheckEmail";
import { nextQuery } from "@/lib/safe-next";
import { LINK_MINUTES } from "@/lib/server/auth";
import { instanceName } from "@/lib/server/instance";
import { signInGuard } from "../guard";
import { cooldownLeft, readPending } from "../pending";

export const metadata: Metadata = { title: "Check your email · Ductmap" };

export default function CheckEmailPage({ searchParams }: PageProps<"/sign-in/check-email">) {
  return (
    <Suspense>
      <Check searchParams={searchParams} />
    </Suspense>
  );
}

async function Check({ searchParams }: Pick<PageProps<"/sign-in/check-email">, "searchParams">) {
  const next = await signInGuard(searchParams);
  const pending = await readPending();
  if (!pending) redirect(`/sign-in${nextQuery(next)}`);
  return (
    <CheckEmail
      email={pending.email}
      subject={`Sign in to ${await instanceName()}`}
      minutes={LINK_MINUTES}
      wait={cooldownLeft(pending.sentAt)}
      next={next}
    />
  );
}
