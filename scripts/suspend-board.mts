// Takes a board down after a report holds up, or puts it back (PRODUCT.md, "Abuse protection").
//
//   npm run suspend-board -- <slug or domain>          suspend
//   npm run suspend-board -- <slug or domain> --undo   put it back
//
// Against production, give it production's database: DATABASE_URL="<from Vercel>" npm run suspend-board -- harbor
//
// Suspending sets boards.suspended_at. Within a couple of minutes its public pages (free link and own domain) answer "This page
// isn't available" with a 404, the sitemap goes and robots.txt lets crawlers see the 404, votes and sign-ups stop, invites stop, and its unsent
// email to visitors is cancelled (anything queued later is cancelled when it comes up). The team can still sign in,
// sees why in the admin, gets its own email (trial, domain), and can export from Settings → Data. Billing isn't
// touched: cancel or refund in Stripe if you decide to. Open reports about the board are marked dealt with. --undo clears suspended_at; cancelled email stays cancelled.
// Our own board (roadmap.<root>) also sits in the home page's hero, which only catches up at the board's next edit
// (src/lib/server/home-board.ts): edit something on it after suspending, or after --undo.
import postgres from "postgres";

const args = process.argv.slice(2);
const undo = args.includes("--undo");
const target = args.find((a) => !a.startsWith("--"))?.trim().toLowerCase();
if (!target) {
  console.error("Usage: npm run suspend-board -- <slug or domain> [--undo]");
  process.exit(1);
}

const url = process.env.DATABASE_URL ?? "postgres://ductmap:ductmap@localhost:5442/ductmap";
const sql = postgres(url, { max: 1, onnotice: () => {} });

try {
  // A slug, a board's own domain, or its free link (harbor.ductmap.app), with or without https://.
  const host = target
    .replace(/^https?:\/\//, "")
    .replace(/[/?#].*$/, "")
    .replace(/:\d+$/, "")
    .replace(/\.$/, "");
  const root = process.env.ROOT_DOMAIN;
  const slug = root && host.endsWith(`.${root}`) ? host.slice(0, -root.length - 1) : host;
  const [board] = await sql<{ id: string; slug: string; name: string; plan: string; custom_domain: string | null; suspended_at: Date | null }[]>`
    select id, slug, name, plan, custom_domain, suspended_at from boards where slug = ${slug} or custom_domain = ${host} limit 1`;
  if (!board) {
    const hint = !root && host.includes(".") ? " For a free link (name.ductmap.app), set ROOT_DOMAIN=ductmap.app or pass just the name." : "";
    console.error(`No board with the link or domain "${target}".${hint}`);
    process.exit(1);
  }
  const owners = await sql<{ email: string }[]>`
    select u.email from members m join users u on u.id = m.user_id where m.board_id = ${board.id} and m.role = 'owner'`;
  const where = board.custom_domain ?? `${board.slug}${root ? `.${root}` : ""}`;
  console.log(`${board.name} (${board.slug}), ${where}, plan ${board.plan}, owner ${owners.map((o) => o.email).join(", ") || "none"}`);

  if (undo) {
    if (!board.suspended_at) console.log("It isn't suspended. Nothing to do.");
    else {
      await sql`update boards set suspended_at = null where id = ${board.id}`;
      console.log("Back up. Its pages return within a couple of minutes. Email cancelled while it was down stays cancelled.");
    }
  } else if (board.suspended_at) {
    console.log(`Already suspended since ${board.suspended_at.toISOString()}. Nothing to do.`);
  } else {
    const done = await sql.begin(async (tx) => {
      await tx`update boards set suspended_at = now() where id = ${board.id}`;
      const mail = await tx`
        update outbox set cancelled_at = now(), last_error = 'Board suspended'
        where board_id = ${board.id} and visitor_id is not null and sent_at is null and cancelled_at is null`;
      const reports = await tx`update reports set resolved_at = now() where board_id = ${board.id} and resolved_at is null`;
      return { mail: mail.count, reports: reports.count };
    });
    console.log(`Suspended. Its pages go dark within a couple of minutes. Cancelled ${done.mail} unsent email; ${done.reports} open report(s) marked dealt with.`);
    console.log("Billing is unchanged: cancel or refund in Stripe if you decide to. Undo with --undo.");
  }
} finally {
  await sql.end();
}
