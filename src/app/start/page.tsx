import { Suspense } from "react";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { Onboarding, OnboardingFallback } from "@/components/start/Onboarding";
import type { StartData } from "@/components/start/types";
import { TRIAL_DAYS } from "@/lib/pricing";
import { DRAFT_COOKIE, draftSchema, emptyDraft } from "@/lib/signup";
import { boardsOf, currentUser } from "@/lib/server/session";
import { LINK_MINUTES, signInMethods } from "@/lib/server/auth";
import { billingOn, foundingOpen } from "@/lib/server/billing";
import { mode } from "@/lib/server/instance";
import { LIMITS } from "@/lib/server/limits";
import { subdomainUrl } from "@/lib/server/admin";
import { draftRow, isDraftId, liveBoard, openDraft } from "@/lib/server/signup";
import type { Tone } from "@/lib/view";

export const metadata: Metadata = {
  title: "Get started · Ductmap",
  description: "Make a public roadmap, feature requests and a changelog for your product in a few minutes.",
};

/**
 * Cloud sign-up (prototypes/31-onboarding.html): build your public page, then make an account to put it live.
 * Self-hosted instances have /setup instead (the proxy sends /start to the 404 there).
 * Everything here depends on the request (the draft, the session), so it streams in behind Suspense.
 */
export default function StartPage({ searchParams }: PageProps<"/start">) {
  return (
    <Suspense fallback={<OnboardingFallback />}>
      <Gate searchParams={searchParams} />
    </Suspense>
  );
}

const NOTICE: Record<string, StartData["notice"]> = {
  taken: { text: "Someone took that link a moment ago. Pick another one, then put your page live.", step: "link" },
  reserved: { text: "That link is reserved. Pick another one, then put your page live.", step: "link" },
  incomplete: { text: "Your page needs a name before it can go live.", step: "website" },
  gone: { text: "That page draft ran out (they last a day). Start again: it only takes a few minutes.", step: null },
  used: { text: "That page is already live, under another account. Sign in with that account to manage it.", step: null },
  limit: { text: `This account has made as many boards as it can for now: ${LIMITS.boardsPerDay} a day, ${LIMITS.boardsOwned} in all. Try again tomorrow, or write to us.`, step: null },
};
const OAUTH = { text: "That sign-in didn’t finish. Try again, or use your email.", step: "account" } as const;

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

async function Gate({ searchParams }: Pick<PageProps<"/start">, "searchParams">) {
  // Request time first: the mode is the running server's, not the build's.
  await connection();
  if (mode() !== "cloud") notFound();
  const sp = await searchParams;
  const asked = first(sp.d);
  const kept = (await cookies()).get(DRAFT_COOKIE)?.value;
  const id = isDraftId(asked) ? asked : isDraftId(kept) ? kept : null;
  const [user, methods] = await Promise.all([currentUser(), signInMethods()]);
  const root = process.env.ROOT_DOMAIN ?? "ductmap.app";

  let draftId: string | null = null;
  let draft = emptyDraft();
  let live: StartData["live"] = null;
  if (id) {
    const open = await openDraft(id);
    if (open) {
      draftId = open.id;
      draft = open.data;
    } else if (user) {
      const board = await liveBoard(id, user.id);
      const row = board && (await draftRow(id));
      const saved = row && draftSchema.safeParse(row.data);
      if (board && saved?.success) {
        draftId = id;
        draft = saved.data;
        const statuses = await db.query.statuses.findMany({ where: eq(schema.statuses.boardId, board.id), orderBy: schema.statuses.position });
        const url = subdomainUrl(board.slug, root);
        live = {
          name: board.name,
          url,
          host: new URL(url).host,
          requestsUrl: `${url}/requests`,
          sections: draft.sections,
          statuses: statuses.map((s) => ({ kind: s.kind, label: s.label, color: s.color as Tone, hidden: s.hidden })),
        };
      }
    }
  }

  const e = first(sp.e);
  const notice = (e && NOTICE[e]) || (first(sp.error) ? OAUTH : null);
  const data: StartData = {
    draftId,
    draft,
    rootDomain: root,
    user: user && { name: user.name, email: user.email, boards: (await boardsOf(user.id)).length },
    methods,
    trial: billingOn() ? { days: TRIAL_DAYS, founding: foundingOpen() } : null,
    linkMinutes: LINK_MINUTES,
    elsewhere: !!draftId && !live && kept !== draftId,
    notice: live ? null : notice,
    live,
  };
  // Not keyed by the draft: making it sets a cookie, which re-renders this page, and the flow must keep its place.
  // Finishing loads the page afresh.
  return <Onboarding data={data} />;
}
