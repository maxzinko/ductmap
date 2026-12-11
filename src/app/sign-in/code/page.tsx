import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { CodeEntry } from "@/components/auth/CodeEntry";
import { nextQuery } from "@/lib/safe-next";
import { LINK_MINUTES } from "@/lib/server/auth";
import { signInGuard } from "../guard";
import { cooldownLeft, readPending } from "../pending";

export const metadata: Metadata = { title: "Enter your code · Ductmap" };

export default function CodePage({ searchParams }: PageProps<"/sign-in/code">) {
  return (
    <Suspense>
      <Code searchParams={searchParams} />
    </Suspense>
  );
}

async function Code({ searchParams }: Pick<PageProps<"/sign-in/code">, "searchParams">) {
  const next = await signInGuard(searchParams);
  const pending = await readPending();
  if (!pending) redirect(`/sign-in${nextQuery(next)}`);
  return <CodeEntry email={pending.email} minutes={LINK_MINUTES} wait={cooldownLeft(pending.sentAt)} next={next} />;
}
