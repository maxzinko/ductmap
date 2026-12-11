// Seeds the "Harbor" demo board from the prototype data (prototypes/shared/roadmap.js), so the app and the
// designs show the same content. Safe to re-run: it replaces the board with slug "harbor".
//
//   npm run db:seed
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { eq } from "drizzle-orm";
import { db, schema } from "../src/db/index.ts";
import { DEFAULT_STATUSES } from "../src/db/defaults.ts";

type Demo = {
  product: { name: string; tagline: string; url: string };
  statuses: { id: string; kind: "backlog" | "planned" | "progress" | "done"; label: string }[];
  areas: { id: string; label: string }[];
  items: {
    id: string;
    type: "feature" | "bug";
    status: string;
    area?: string;
    title: string;
    votes: number;
    eta?: string | null;
    shipped?: string;
    updated: string;
    description: string;
  }[];
  requests: {
    id: string;
    title: string;
    votes: number;
    status: "open" | "review" | "accepted" | "declined";
    item?: string;
    author: string;
    created: string;
    description: string;
  }[];
  changelog: { id: string; date: string; version: string; title: string; tags: string[]; items: string[]; body: string; notes: string[] }[];
};

const sandbox = { window: {} as { DUCTMAP?: Demo } };
runInNewContext(readFileSync(new URL("../prototypes/shared/roadmap.js", import.meta.url), "utf8"), sandbox);
const demo = sandbox.window.DUCTMAP!;

const STATUS_STYLE = Object.fromEntries(DEFAULT_STATUSES.map(({ kind, color, description }) => [kind, { color, description }])) as Record<
  (typeof DEFAULT_STATUSES)[number]["kind"],
  { color: (typeof DEFAULT_STATUSES)[number]["color"]; description: string }
>;

// "Nov" → this year's month, "Q1" → next year's quarter. The demo's today is 14 Nov 2026.
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function target(eta?: string | null) {
  if (!eta) return { targetKind: "none" as const, targetValue: null };
  const m = MONTHS.indexOf(eta);
  if (m >= 0) return { targetKind: "month" as const, targetValue: `2026-${String(m + 1).padStart(2, "0")}` };
  if (/^Q[1-4]$/.test(eta)) return { targetKind: "quarter" as const, targetValue: `2027-${eta}` };
  return { targetKind: "soon" as const, targetValue: null };
}

const REQUEST_STATUS = { open: "new", review: "review", accepted: "accepted", declined: "declined" } as const;

// Fresh requests waiting in the admin's inbox (prototypes/30-admin-triage.html), on top of the demo's requests. Five
// plainly repeat an existing request or roadmap item, so triage shows "Possible duplicate" on them (found by keyword
// similarity, src/lib/similar.ts). One waits for approval. `votes` counts the author's own vote.
const INCOMING: {
  title: string;
  description: string;
  type?: "feature" | "bug";
  status?: "new" | "pending";
  votes: number;
  author: string;
  created: string;
  reply?: string;
}[] = [
  { title: "Apple Pay and Google Pay at checkout", votes: 3, author: "Hana K.", created: "2026-11-13", description: "Our clients pay on their phones. A wallet button would save them typing a card number." },
  { title: "Remind clients automatically when an invoice is late", votes: 5, author: "Marco V.", created: "2026-11-12", description: "I spend Friday afternoons chasing payments by email. Could Harbor nudge them for me?" },
  { title: "Send the same invoice every month", votes: 2, author: "Grace A.", created: "2026-11-14", description: "Retainer clients get an identical invoice on the 1st of every month. Recurring invoices would save me copying last month’s by hand." },
  { title: "Two-factor authentication", votes: 14, author: "Jonas E.", created: "2026-11-10", description: "Our finance team needs 2FA before we can move all our clients over to Harbor.", reply: "Thanks, Jonas. Security keys and authenticator apps are both on our list; we’re sizing this up for early next year." },
  { title: "Attach receipts and files to an invoice", votes: 9, author: "Amara O.", created: "2026-11-11", description: "Expenses we re-bill need the receipt attached, or the client asks for it a week later." },
  { title: "Webhook when an invoice is paid", votes: 8, author: "Lukas B.", created: "2026-11-09", description: "We want to unlock project files in our own app the moment a client pays." },
  { title: "Zapier or Make integration", votes: 4, author: "Sofia R.", created: "2026-11-13", description: "Create an invoice when a deal closes in Pipedrive, without copying anything." },
  { title: "Turn an approved quote into an invoice", votes: 7, author: "Ben T.", created: "2026-11-08", description: "Clients approve a quote by email, then I retype every line into an invoice." },
  { title: "Send invoices to many clients at once", votes: 3, author: "Petra N.", created: "2026-11-12", description: "At the end of the month I send 40 invoices one by one. A bulk send would save me an hour." },
  { title: "Invoice preview is blank in Safari", type: "bug", votes: 2, author: "Kai L.", created: "2026-11-14", description: "Safari 18 on macOS shows an empty white box where the invoice preview should be." },
  { title: "Invoices in the client’s own language", status: "pending", votes: 1, author: "Elif S.", created: "2026-11-15", description: "Half our clients read German. The invoice and its email should follow the language set on the client." },
];

// Team replies on a few of the demo's requests, shown under them on the public page.
const REPLIES: Record<string, string> = {
  r1: "We’re testing Apple Pay through Stripe right now. If it holds up, it ships with the next payments release.",
  r10: "A mobile app is a big one. We’re looking at how people invoice on site first, so keep the details coming.",
};

// Names for the demo voters, so avatars in the admin show initials.
const FIRST = ["Ana", "Bram", "Chloé", "Dev", "Eli", "Fatima", "Gus", "Hiro", "Iva", "Joel", "Kemi", "Lars", "Mina", "Noor", "Oskar", "Pia", "Quinn", "Rafa", "Suki", "Teo", "Uma", "Vik", "Wren", "Yara", "Zane"];
const voterName = (i: number) => `${FIRST[i % FIRST.length]} ${String.fromCharCode(65 + ((i * 7 + Math.floor(i / FIRST.length)) % 26))}.`;
const emailOf = (name: string) =>
  `${name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z]+/g, ".")
    .replace(/\.$/, "")}@example.com`;

await db.transaction(async (tx) => {
  await tx.delete(schema.boards).where(eq(schema.boards.slug, "harbor"));

  // A dev owner, so `npm run dev` skips the setup wizard and you can sign in to the admin. The sign-in email goes
  // to Mailpit (http://localhost:8035) with SMTP_URL from .env.example, or to the server log without it.
  const [owner] = await tx
    .insert(schema.users)
    .values({ name: "Dev Owner", email: "owner@example.com", emailVerified: true })
    .onConflictDoUpdate({ target: schema.users.email, set: { name: "Dev Owner" } })
    .returning();

  const [board] = await tx
    .insert(schema.boards)
    .values({
      slug: "harbor",
      name: demo.product.name,
      tagline: demo.product.tagline,
      websiteUrl: `https://${demo.product.url}`,
      brandColor: "#5a3cf0",
      plan: "self",
    })
    .returning();

  const statusRows = await tx
    .insert(schema.statuses)
    .values(
      demo.statuses.map((s, i) => ({
        boardId: board.id,
        kind: s.kind,
        label: s.label,
        position: i,
        ...STATUS_STYLE[s.kind],
      })),
    )
    .returning();
  const statusId = Object.fromEntries(demo.statuses.map((s, i) => [s.id, statusRows[i].id]));

  const areaRows = await tx
    .insert(schema.areas)
    .values(demo.areas.map((a, i) => ({ boardId: board.id, name: a.label, position: i })))
    .returning();
  const areaId = Object.fromEntries(demo.areas.map((a, i) => [a.id, areaRows[i].id]));

  const perStatus: Record<string, number> = {};
  const itemRows = await tx
    .insert(schema.items)
    .values(
      demo.items.map((it) => ({
        boardId: board.id,
        type: it.type,
        statusId: statusId[it.status],
        areaId: it.area ? areaId[it.area] : null,
        title: it.title,
        description: it.description,
        position: (perStatus[it.status] = (perStatus[it.status] ?? -1) + 1),
        shippedOn: it.shipped ?? null,
        updatedAt: new Date(it.updated),
        ...target(it.eta),
      })),
    )
    .returning();
  const itemId = Object.fromEntries(demo.items.map((it, i) => [it.id, itemRows[i].id]));

  // Voters: enough confirmed demo visitors to cover the biggest vote count. Vote i goes to visitor i.
  const most = Math.max(...demo.items.map((i) => i.votes), ...demo.requests.map((r) => r.votes));
  const visitorRows = await tx
    .insert(schema.visitors)
    .values(
      Array.from({ length: most }, (_, i) => ({
        boardId: board.id,
        email: `voter${i + 1}@example.com`,
        name: voterName(i),
        verifiedAt: new Date("2026-06-01"),
      })),
    )
    .returning();

  const authors = await tx
    .insert(schema.visitors)
    .values(
      [...demo.requests, ...INCOMING].map((r) => ({
        boardId: board.id,
        email: emailOf(r.author),
        name: r.author,
        verifiedAt: new Date(r.created),
      })),
    )
    .returning();

  const requestRows = await tx
    .insert(schema.requests)
    .values(
      demo.requests.map((r, i) => ({
        boardId: board.id,
        title: r.title,
        description: r.description,
        status: REQUEST_STATUS[r.status],
        authorId: authors[i].id,
        itemId: r.item ? itemId[r.item] : null,
        createdAt: new Date(r.created),
        ...(REPLIES[r.id] ? { reply: REPLIES[r.id], replyById: owner.id, replyAt: new Date("2026-11-13T09:30:00Z") } : {}),
      })),
    )
    .returning();

  const incomingRows = await tx
    .insert(schema.requests)
    .values(
      INCOMING.map((r, i) => ({
        boardId: board.id,
        type: r.type ?? "feature",
        title: r.title,
        description: r.description,
        status: r.status ?? "new",
        authorId: authors[demo.requests.length + i].id,
        // Posted mid-morning, a minute apart, so "Newest" has a stable order.
        createdAt: new Date(`${r.created}T09:${String(10 + i).padStart(2, "0")}:00Z`),
        ...(r.reply ? { reply: r.reply, replyById: owner.id, replyAt: new Date(`${r.created}T15:00:00Z`) } : {}),
      })),
    )
    .returning();

  const voteRows = [
    ...demo.items.flatMap((it, i) =>
      visitorRows.slice(0, it.votes).map((v) => ({ boardId: board.id, visitorId: v.id, itemId: itemRows[i].id, confirmed: true })),
    ),
    ...demo.requests.flatMap((r, i) =>
      visitorRows.slice(0, r.votes).map((v) => ({ boardId: board.id, visitorId: v.id, requestId: requestRows[i].id, confirmed: true })),
    ),
    // Incoming requests: the author's vote, then a few demo voters (some of whom voted for the duplicate too).
    ...INCOMING.flatMap((r, i) =>
      [authors[demo.requests.length + i], ...visitorRows.slice(i * 3, i * 3 + r.votes - 1)].map((v, k) => ({
        boardId: board.id,
        visitorId: v.id,
        requestId: incomingRows[i].id,
        confirmed: true,
        createdAt: new Date(`${r.created}T${String(10 + k).padStart(2, "0")}:00:00Z`),
      })),
    ),
  ];
  for (let i = 0; i < voteRows.length; i += 1000) await tx.insert(schema.votes).values(voteRows.slice(i, i + 1000));

  for (const c of demo.changelog) {
    const [post] = await tx
      .insert(schema.posts)
      .values({
        boardId: board.id,
        title: c.title,
        // The body is Markdown: the summary, then the release notes as a list ("- New: …", "- Fixed: …").
        body: [c.body, c.notes.map((n) => `- ${n}`).join("\n")].filter(Boolean).join("\n\n"),
        version: c.version,
        tags: c.tags,
        status: "published",
        publishedAt: new Date(`${c.date}T10:00:00Z`),
      })
      .returning();
    if (c.items.length) await tx.insert(schema.postItems).values(c.items.map((i) => ({ postId: post.id, itemId: itemId[i] })));
  }

  await tx.insert(schema.members).values({ boardId: board.id, userId: owner.id, role: "owner" });
  await tx
    .insert(schema.instance)
    .values({ id: 1, authSecret: randomBytes(32).toString("base64url"), setupCompletedAt: new Date() })
    .onConflictDoUpdate({ target: schema.instance.id, set: { setupCompletedAt: new Date(), setupTokenHash: null } });

  console.log(
    `Seeded "${board.name}": ${itemRows.length} items, ${requestRows.length + incomingRows.length} requests, ${voteRows.length} votes, ${demo.changelog.length} posts. Sign in as owner@example.com.`,
  );
});

process.exit(0);
