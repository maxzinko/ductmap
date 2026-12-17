# Configuration

Ductmap reads its settings from environment variables. With Docker Compose, put them in a `.env` file next to
`compose.yaml` and run `docker compose up -d` to apply a change.

Only `APP_URL` and `POSTGRES_PASSWORD` matter on day one. Email and sign-in providers can also be set in the setup
wizard. Email and the Gemini key can be changed later under Settings → Email and Settings → AI; GitHub and Google
only through `.env`. When a value is set both here and in the
app, the environment variable wins.

## Basics

| Variable | Default | What it does |
| --- | --- | --- |
| `APP_URL` | `http://localhost:3000` | The address people open, with `https://` and no trailing slash. Links in emails, the RSS feed and the sign-in callbacks all use it. |
| `POSTGRES_PASSWORD` | `ductmap` | The database password. Postgres only reads it when it creates the database, so changing it later doesn't change the password. |
| `PORT` | `3000` | The host port Compose publishes the app on. `127.0.0.1:3000` keeps it reachable from the server only, which is what you want behind a reverse proxy. |

## AUTH_SECRET

Signs sign-in sessions and encrypts the secrets you type into the app: the SMTP password, OAuth client secrets and
the Gemini key.

You don't have to set it. Without it, the app generates one on first start and keeps it in the database. That's fine
until someone gets hold of a database dump, because the key to the encrypted values is in the same dump. Setting
`AUTH_SECRET` in `.env` keeps the key out of the database:

```sh
AUTH_SECRET=<output of: openssl rand -base64 32>
```

Set it before you run setup, and don't change it afterwards. A new value signs everyone out, and the app can no
longer read the passwords and keys saved in Settings, so you'd have to enter them again.

## Email

| Variable | What it does |
| --- | --- |
| `SMTP_URL` | The SMTP server, as a URL. `smtp://user:pass@host:587` uses STARTTLS. `smtps://user:pass@host:465` uses TLS from the start. Add `?secure=false` for a server without encryption. URL-encode special characters in the password (`@` is `%40`). |
| `EMAIL_FROM` | The sender, like `Harbor <updates@harbor.app>`. Visitor emails use your board's name with this address. Default: `Ductmap <noreply@<APP_URL host>>`. Only used with `SMTP_URL`; email set up in the app has its own From field. |

More in [email.md](email.md).

## Sign-in with GitHub and Google

| Variable | What it does |
| --- | --- |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | A GitHub OAuth app. Shows "Continue with GitHub" on the sign-in page. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | A Google OAuth client. Shows "Continue with Google". |

Email sign-in always works. These only add buttons. Only people already on the team can sign in either way.
Setting up the apps is in [sign-in.md](sign-in.md).

## Behind a proxy

| Variable | Default | What it does |
| --- | --- | --- |
| `CLIENT_IP_HEADER` | unset: the last `X-Forwarded-For` entry, the one your proxy added | A header that holds only the visitor's IP, for the rate limits on sign-in, codes and posting. Behind Cloudflare, use `cf-connecting-ip`. Only name a header your outermost proxy always sets: visitors can send any header they like. |
| `TRUSTED_PROXIES` | private networks | Comma-separated IPs or CIDR ranges of proxy hops that sign-in skips when it reads `X-Forwarded-For` from the end. Only matters with two hops, like a load balancer in front of nginx. The default is `127.0.0.1`, `::1`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16` and `fc00::/7`. |

See [reverse-proxy.md](reverse-proxy.md).

## Optional

| Variable | Default | What it does |
| --- | --- | --- |
| `GEMINI_API_KEY` | none | Lets the changelog composer draft a post from the items that shipped, with Google's Gemini. Can also be set in Settings → AI. Ductmap works the same without it. |
| `VISITOR_CODES_PER_HOUR` | `300` | How many email confirmation codes one board sends per hour, across all visitors. A ceiling against someone using your board to send email to strangers. Raise it if a launch brings a big rush of voters. Every other limit is in `src/lib/server/limits.ts`. |
| `UPLOADS_DIR` | `/app/uploads` in Docker | Where uploaded logos and images go. The Compose file mounts the `uploads` volume here. |
| `DATABASE_POOLED` | unset | Set to `true` when `DATABASE_URL` points at a transaction pooler such as PgBouncer or Supabase on port 6543. It turns off prepared statements, which those poolers can't keep. Neon's `-pooler` addresses are detected without it. |

## Set by the image

You shouldn't need to touch these. The Docker image and Compose file set them.

| Variable | Value | What it does |
| --- | --- | --- |
| `DATABASE_URL` | built from `POSTGRES_PASSWORD` | The Postgres connection string. `compose.yaml` sets it, so a line in `.env` has no effect. To use a Postgres outside Compose, override it in a `compose.override.yaml` (below). Ductmap is tested on Postgres 17. |
| `DUCTMAP_MODE` | `self` | `self` serves one instance's boards. `cloud` is for the hosted service. |
| `MIGRATE_ON_START` | `true` | Brings the database schema up to date when the app starts. |
| `MIGRATIONS_DIR` | `/app/drizzle` | Where those migrations are. |

## Settings `.env` can't reach

Compose passes the container only the variables listed in `compose.yaml`. For anything else, or to change a value
Compose sets itself, add a `compose.override.yaml` next to `compose.yaml`. Compose reads it automatically:

```yaml
services:
  app:
    environment:
      DATABASE_URL: postgres://ductmap:secret@db.internal:5432/ductmap
```

## Cloud only

`ROOT_DOMAIN` (boards live at `<slug>.<ROOT_DOMAIN>`) and `CRON_SECRET` (protects `/api/cron/jobs`, which a
scheduler calls when the app doesn't run its own background jobs) are for running Ductmap as a multi-board service.
A self-hosted instance doesn't need either.

In the cloud, people sign up at `/start`, and some links are reserved (`www`, `api`, `admin`, `roadmap` and others).
`RESERVED_SLUG_OWNERS` hands a reserved link to one account: comma-separated `email:slug` pairs, for example
`you@example.com:roadmap`. That person signs in first, then picks the link at `/start`.

`CRON_HEARTBEAT_URL` is an uptime monitor's heartbeat (Better Stack, say). The background jobs send it a GET after a
run in which the database answered (at most once every 4.5 minutes), so the monitor alerts when they stop or the
database is down. A failed ping never fails the jobs. It works
on a self-hosted instance too (pass it through a `compose.override.yaml`, above).

### Billing (cloud)

Ductmap Cloud bills through Stripe. Without `STRIPE_SECRET_KEY` there's no billing at all: no trial and no Plan &
billing section. (The site's pricing page is written for billing being on; only its founding price follows
`FOUNDING_PRICE`.) A self-hosted instance never bills.

Boards made while billing was off have no trial of their own. Within an hour or so of the key being set, the
background jobs give each of them the same 14 days of Pro, starting then, and email its owners once to say so: up to
100 boards a run, oldest first, until none are left. A board that's comped (Ductmap's own), subscribed, or had a trial
already is left alone, so turning the key off and on again starts no board's trial twice.

| Variable | What it does |
| --- | --- |
| `STRIPE_SECRET_KEY` | Turns billing on. New boards start with 14 days of Pro, no card needed, and drop to Free when it ends unless they upgrade. Free then fits 5 people, invites included. |
| `STRIPE_WEBHOOK_SECRET` | The signing secret of the webhook at `<APP_URL>/api/stripe/webhook`. Stripe tells the app about payments, cancellations and failed cards through it. Several secrets, comma-separated, are accepted too (two endpoints, or the Stripe CLI next to the real one). |
| `STRIPE_MANAGED_PAYMENTS` | `true` makes Stripe the merchant of record (Managed Payments): it adds and files VAT and sales tax, and handles receipts and refunds. Needs Managed Payments turned on in the Stripe Dashboard. |
| `DUCTMAP_INSTANCE` | The name stamped on every subscription and checkout this deployment makes (`metadata.ductmap_instance`). Ductmap only refunds a subscription by itself when the name matches, and never touches one stamped with another name, so a staging copy or a restored database sharing the Stripe account leaves this deployment's alone. Ones with no name (made by hand in the Dashboard) are cancelled after a full refund of their latest payment, and otherwise only when a board with that Stripe customer is deleted. Defaults to APP_URL's host. A comma list also accepts earlier names, e.g. `ductmap.com,www.ductmap.com` after a domain change; the first is the one stamped. |
| `BILLING_ALERT_EMAIL` | Where billing alerts go: what billing won't settle by itself (see below). Defaults to the contact address on the site. |
| `FOUNDING_PRICE` | `on` sells Pro at the founding price ($9 a month, $90 a year), kept for as long as that subscription lasts. Otherwise $12 and $120. The landing and pricing pages are built with it, so redeploy after changing it. |

`scripts/stripe-setup.mjs` creates the product, its four prices, the customer portal and the webhook in a Stripe
account. Run it once per account (test and live), and again after changing prices or after an update that handles
more webhook events (it updates the endpoint's event list in place). A live key also needs `--live`:

```sh
STRIPE_SECRET_KEY=sk_live_… node scripts/stripe-setup.mjs --live \
  --webhook-url https://ductmap.com/api/stripe/webhook --secret-out ~/.config/ductmap/stripe-webhook-secret
```

The webhook's signing secret goes to that file (a new one, readable only by you; keep it outside the repo), never to
the terminal. Set it as `STRIPE_WEBHOOK_SECRET` and delete the file. If an endpoint for that address already exists on
another Stripe API version, the script leaves it alone and says so. Replacing it takes two runs, so no event is missed:

1. `--replace-webhook --secret-out FILE` makes the new endpoint next to the old one and saves its secret. Set
   `STRIPE_WEBHOOK_SECRET` to both secrets, `old,new`, and redeploy: the app accepts either while both send.
2. `--delete-old-webhook we_…` removes the old endpoint. It refuses while no endpoint on the current API version exists
   for that address. Then `STRIPE_WEBHOOK_SECRET` can go back to just the new secret.

In the Stripe Dashboard, under **Billing → Revenue recovery → Retries**, set what happens **if all retries for a
payment fail** to **cancel the subscription**. The board then moves to Free when Stripe gives up. Ductmap also stops
treating a subscription as paid 14 days after it first went past due, and re-checks past-due subscriptions twice a day
and others whose period ended without news from the webhook, but Stripe cancelling is the clean ending.

A board pays through one subscription, the one stored for it. Ductmap's whole refund policy:

- **A duplicate** is one of this deployment's subscriptions that's newer than the board's own while the board's own
  still pays (past-due grace included): two checkouts finished at once. It's cancelled, its open invoices are voided,
  and every payment made on it is refunded (each refund is stamped with this deployment's name). A refund Stripe
  refuses, or that comes back failed or waiting on the customer (or fails later, `refund.failed`), and a payment
  recorded by hand that Stripe can't refund, raise an alert. If the newer one happened to be stored first, the older one becomes the board's own and the newer one is
  the duplicate, so the outcome doesn't depend on which webhook came first. That's only for subscriptions made within a
  day of each other, as overlapping checkouts are; otherwise it's an alert.
- **A superseded** subscription was the board's own until another took over: it had ended, or it was still live but
  stopped paying (past its grace, unpaid, paused). A live one is cancelled and its open invoices voided. It's never
  refunded, and a payment on it from about then on (an hour's margin, for clocks and payments under way) raises an
  alert.
- What's decided is stored with the decision (`billing_closures`) and carried out right after; if Stripe is down, or
  refuses the key, it's tried again on each run of the background jobs until it's done. Before acting, the subscription's deployment
  name is checked again, so a copy of the database elsewhere on the same Stripe account never closes this one's.
- **Deleting a board** expires its open checkouts (this deployment's and unnamed ones), and writes every live
  subscription on its Stripe customer that's this deployment's or has no name (made by hand in the Dashboard) down to
  close, in the delete's transaction. Once the delete commits they're cancelled and their open invoices voided (by the
  sweep, if Stripe is down then). Nothing is refunded: the delete dialog says unused time isn't. Ones stamped with
  another deployment's name are left alone. If Stripe can't be reached within 15 seconds, or anything else fails, the
  delete rolls back and nothing was cancelled. While the customer has a second paying subscription, the delete is
  refused: one of ours is closed within minutes, one made by hand has to be cancelled in Stripe first.
- **After a delete**, a subscription of this deployment's for that board that's still live (a checkout left open) is
  cancelled. A payment after the delete isn't refunded: it raises an alert.
- **A dispute** on a payment for one of this deployment's subscriptions cancels that subscription at once, without a
  refund (the dispute takes the money back already), and voids its open invoices, so its board falls to Free, and
  raises an alert; so does the dispute's outcome when it closes. An inquiry (a dispute whose status starts with
  `warning_`, no money taken back yet) is only an alert, until it escalates: when the money is taken back
  (`charge.dispute.funds_withdrawn`) it's handled like any dispute. An **early fraud warning** raises an alert naming the board and the charge, so you
  can refund it before it turns into a dispute; nothing is refunded automatically. Ones on payments that aren't for a
  board here are only logged.
- **A refund made outside Ductmap** (in the Dashboard, or by Link's support under Managed Payments) of all of a
  subscription's latest payment (made by hand in the Dashboard or not) ends that subscription, as the Terms say: it's
  cancelled at once, its open invoices voided, nothing more is refunded, its board falls to Free, and it raises an
  alert. What counts is what Stripe has as refunded when the event is handled, so partial refunds that add up to all of
  it count, and one that failed meanwhile doesn't. A partial refund, one of an older payment, or one whose subscription
  is gone from Stripe is only an alert. If such a refund later fails or is cancelled, that's an alert too: the customer
  may have lost both the refund and the subscription. Ductmap's own refunds (a duplicate's) are passed over, and
  refunds on payments that aren't for this deployment's or an unnamed subscription are only logged.
- **A payment on the board's own subscription after it ended** (an invoice Stripe wouldn't void) raises an alert.
- Nothing else is refunded automatically. A subscription made by hand is never refunded, and while its board lives
  it's only cancelled after a full refund of its latest payment: otherwise cancel it in Stripe. To change a board's plan or price by hand, edit its existing subscription instead.
- A webhook event that fails is answered with an error, and Stripe sends it again, for up to three days. One Stripe
  refused for good (a 400 it would give again) raises an alert instead and counts as done.

Once a day each board is compared with Stripe, and each deleted one for 90 days. It only raises alerts, and re-fetches
what's out of date: a subscription whose stored status is, and a paying one that's the customer's only live
subscription but isn't stored for the board (a missed webhook), which then goes through the same rules a webhook
would. A subscription made in the last ten minutes is left to its events, and one closed before is left to its
closure's alerts. A payment on a closed subscription only raises an alert while some of it is still unrefunded. The
board's row is read again just before it's compared. The background jobs, the daily check included, start no new work after 40 seconds a run, within the cron
route's one-minute limit; what's left goes on the next run. The webhook route and the Settings page (where a board is
deleted) have the same one-minute limit.

An **alert** is a row in `billing_alerts`, an error in the server log and an email to `BILLING_ALERT_EMAIL`, once each.
Look it up in the Stripe Dashboard and settle it by hand. The reasons:

| Reason | What happened |
| --- | --- |
| `paid_after_delete`, `live_after_delete` | A payment on a deleted board's customer, or a subscription there that's still live. |
| `paid_after_supersede`, `paid_after_cancel` | A payment on a subscription another one had replaced, or on a board's own after it ended. |
| `duplicate_paid_late` | A payment on a duplicate after its refunds were done that no event told about. Check it was refunded. |
| `two_paying`, `multiple_live` | A board pays, or could pay, through more than one subscription. |
| `untracked_live` | A board's customer has one live subscription that isn't the board's own. A paying one is taken up. |
| `refund_failed`, `close_failed` | A refund failed or can't be made here (or one made outside Ductmap failed or was cancelled), or Stripe refused to cancel a subscription. |
| `dispute`, `dispute_closed` | A payment was disputed (its subscription is cancelled, unless it's an inquiry), or a dispute closed, with its outcome. |
| `refunded` | A payment was refunded outside Ductmap. All of the latest one ends its subscription. |
| `fraud_warning` | Stripe warns a payment may be fraud. Refund it before it becomes a dispute. |
| `event_failed` | A webhook event Stripe refused to act on for good. |
| `closure_overdue` | A subscription that had to be closed still isn't after three hours. |
| `closing_stored` | A subscription that had to be closed is a board's own. Nothing was done. |
| `status_mismatch` | A board's stored status has disagreed with Stripe for over a day. |
| `stripe_refused`, `check_failed` | Stripe refuses the key (`STRIPE_SECRET_KEY`), or the daily check failed for a board (once a day each). |

Refunds work under Managed Payments too; Stripe refunds the tax with them.


### Custom domains (cloud)

A Pro board can serve its page on its own domain, like `roadmap.yourapp.com` (Settings → Domain). Ductmap Cloud runs
on Vercel, and the domain is added to the app's own Vercel project through Vercel's REST API, which issues the HTTPS
certificate. Without these variables the Domain section says custom domains aren't set up on this server.

| Variable | What it does |
| --- | --- |
| `VERCEL_API_TOKEN` | A Vercel access token that can manage the project's domains. A token scoped to just this project is enough, and keeps it away from the team's other projects. |
| `VERCEL_PROJECT_ID` | The Vercel project the app runs as (`prj_…`). |
| `VERCEL_TEAM_ID` | The team that owns the project (`team_…`). Leave it out for a project on a personal account. |
| `DOMAIN_DENYLIST` | Optional. Comma-separated domains no board may connect, each with its subdomains (`acme.com,other.dev`). List your own other domains here, especially ones on the same Vercel account. |

- Custom domains come with Pro (its trial included), whether billing is on or not.
- The owner adds the domain, and Settings shows the DNS records to create: a CNAME for a subdomain, or an A record for a
  root domain (Vercel's recommended values for the project), and a TXT record `_ductmap-challenge.<domain>` holding the
  board's own random token. That TXT record is the proof the domain is theirs: pointing at Vercel proves nothing, since
  every board shares the project (and an old board's CNAME may still point there). Until Ductmap sees the token in DNS,
  the domain isn't added to Vercel and shows no board. Several boards may wait on one domain; the first to prove it
  gets it and the others are let go (their owners get an email). A domain not proven within 7 days is let go too.
- Once proven, the domain goes to Vercel. When the domain is used on another Vercel account, Vercel asks for its own TXT
  record too, shown in the table. A domain already on the project that Ductmap didn't add, and one Vercel refuses (on
  another project or account), are never taken over: Settings says why. Your own other domains can't be taken
  either, since nobody else can write their TXT records; `DOMAIN_DENYLIST` keeps them out altogether.
- One check per domain runs at a time (the jobs and "Check now" can't overlap). Ductmap records that it asked Vercel to
  add a domain before asking, and that Vercel said yes after; only a domain Vercel confirmed adding (or one whose
  answer was lost, if Vercel has it) is ever taken off again, so a disconnect during an add never removes a domain
  someone else put on the project.
- It waits for Vercel's verification, then the certificate: Ductmap checks that `https://<domain>/api/health` answers as
  Ductmap (`"app":"ductmap"`). Only then is the domain live: the board serves on it, links, emails, the RSS feed,
  `robots.txt`, `sitemap.xml` and sign-in use it, and `<slug>.<ROOT_DOMAIN>` redirects to it (307, cached by the
  browser for a minute; the proxy remembers hosts for 15 seconds), so disconnecting takes effect within a minute.
- The background jobs check a waiting domain on each run at first, then less often over the first day (self-hosted;
  the cloud's jobs run every hour, so there it's checked on each run, and "Check now" in Settings checks at once, as
  does an open Settings page every 30 seconds for its first 10 minutes), and a live one every six hours, its TXT
  record included. In the cloud a failed or broken domain's next check is the next hourly run, so a domain that
  stops working falls back to the free link within an hour or two. A live domain that fails two checks in a row (or at once, if Vercel no
  longer verifies it or it was taken off the project by hand; it's never added back quietly) is broken: the board goes
  back to its free link until it works again. A broken domain without its TXT record loses its proof, so another
  board can prove it; so does one that's waiting (refused, or set up outside Ductmap), and nothing is added to Vercel
  without the TXT record in DNS at that moment. DNS not answering for the TXT record proves nothing: a live domain
  meanwhile stands or falls by Vercel and the HTTPS check, and after an hour of no answer the record counts as gone.
  The owners get an email, with the reason, when it goes live and when it breaks: at most one an
  hour, so a quick flap sends nothing, and a domain still broken after the hour gets its email then.
- Adding is limited to 10 tries an hour per board and 20 per person, refused ones included; "Check now" to one every
  10 seconds. A board that leaves Pro stops being checked, and nothing of it goes live.
- The jobs keep the last 15 seconds of their 40-second budget for custom domains, so a long email backlog can't starve
  them.
- Removing the domain, deleting the board, or the board going back to Free (after its trial, or a lapsed subscription's
  grace) takes the domain off Vercel; the jobs finish what Vercel didn't answer. Vercel saying the domain isn't on the
  project is believed only once the project itself answers (a wrong project or team keeps the row and raises the alert
  below).
- If Vercel refuses the token, the team or the project, owners see "custom domains are temporarily unavailable" and
  `BILLING_ALERT_EMAIL` (or the contact address) gets an alert, at most once a day (stored in `billing_alerts` as
  `domains_config`). Vercel's answers are read by status and `error.code` only: `project_not_found`, `team_not_found`,
  `forbidden` (without a domain in the body) and 401/402 are the setup; 404 `not_found`/`domain_not_found` is a domain
  not on the project (believed only once the project itself answers); 409, a 403 naming the domain, and
  `domain_already_in_use`, `domain_taken`, `domain_already_exists`, `invalid_domain`, `domain_not_allowed` are refusals.
  Any other answer is retried later and logged with its body. The same address also hears, at most once a day each,
  when taking a let-go domain off Vercel has failed for over a day (`domains_release`), and when a domain a board has
  proved keeps turning up on the project without Ductmap having added it (`domains_outside`).

Self-hosted instances don't use any of this: the board lives on `APP_URL`'s host, and HTTPS comes from your proxy.
