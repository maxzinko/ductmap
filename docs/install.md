# Install

Ductmap runs as two containers: the app and Postgres 17. Any Linux server with Docker and Docker Compose will do.

## 1. Get it running

```sh
git clone https://github.com/maxzinko/ductmap.git
cd ductmap
```

Make a `.env` file next to `compose.yaml`:

```sh
APP_URL=https://roadmap.example.com
POSTGRES_PASSWORD=paste-a-long-random-string-here
PORT=127.0.0.1:3000
```

- `APP_URL` is the address people will open, with `https://`. Links in emails use it.
- `POSTGRES_PASSWORD`: run `openssl rand -hex 24` and paste what it prints. Stick to letters and digits. Characters
  like `@`, `/` or `$` break the database address or get changed when Compose reads the file.
- `PORT=127.0.0.1:3000` keeps the app reachable from this server only. Your reverse proxy talks to it there, and
  nobody can get around the proxy. See [reverse-proxy.md](reverse-proxy.md) for why that matters.

Compose reads this file when it starts the containers. Everything else is optional and listed in
[configuration.md](configuration.md). Don't copy `.env.example` here: it's for local development, and its
`SMTP_URL` points at a test mail server that only exists on a developer's machine.

Then start it:

```sh
docker compose up -d --build
```

The first build takes a few minutes. On start, the app creates the database tables. It does the same after every
upgrade, so there is no separate migrate step.

## 2. Put it behind HTTPS

Point your domain's DNS at the server and set up a reverse proxy. With Caddy that's three lines, and it gets the
certificate itself. Setups for Caddy, nginx, Traefik and Cloudflare are in [reverse-proxy.md](reverse-proxy.md).

Do this before setup. With an `https://` `APP_URL`, the app marks its cookies as HTTPS-only, and a browser on plain
`http://` drops them. Setup would accept your token and then forget it on the next step.

> Want to finish setup before DNS is ready? Open an SSH tunnel, `ssh -L 3000:127.0.0.1:3000 you@your-server`, and
> use `http://localhost:3000`. Chrome and Firefox keep HTTPS-only cookies on `localhost`. The server check will point out that
> you didn't open `APP_URL`; choose **Continue anyway**.

## 3. Finish setup in the browser

A fresh instance belongs to whoever finishes setup first. To make sure that's you, the app prints a one-time setup
token to its log:

```sh
docker compose logs app | grep -A2 "setup token" | tail -1
```

Nothing yet? The app takes a few seconds to start; run it again. A new token is printed each time the app starts,
until setup is done, and only the newest one works. `tail -1` shows that one.

Open your `APP_URL`. Every page sends you to the setup wizard. It asks for the token, then walks you through:

1. **Server.** It tests the database, the address you opened against `APP_URL`, and the upload folder, and explains
   how to fix anything that fails.
2. **Owner.** Your name and email. That makes you the owner. There are no passwords: you sign in with a link or a
   6-digit code sent by email.
3. **Product.** Your product's name, website and colour. Paste your website address and the wizard reads the name,
   tagline, colour and icon from it.
4. **Email.** The SMTP server, with a test email. You can skip it and set it up later under Settings → Email. Until
   then, visitors can't confirm their votes, and your own sign-in emails are printed to the log. See
   [email.md](email.md).
5. **Extras.** Sign-in with GitHub or Google, and a Gemini key for drafting changelog posts. All optional.

## 4. Check it

- `/admin/health` (signed in as the owner) runs the server checks again and shows the version, the
  database and the email status.
- `/api/health` returns `{"ok":true,"db":"up","app":"ductmap"}` and status 200 when the app and the database are fine, and 503 when
  the database is down. Point your uptime monitor here. Docker's own healthcheck uses it too.

## Where things live

| What | Where |
| --- | --- |
| Database | the `db` Docker volume |
| Uploaded logos and images | the `uploads` Docker volume |
| Settings you entered in the wizard | the database (passwords and API keys encrypted, see [configuration.md](configuration.md#auth_secret)) |
| Background jobs (queued emails, the weekly digest) | inside the app process, every 15 seconds. Nothing extra to run. |

Back up both volumes. [upgrade-and-backup.md](upgrade-and-backup.md) shows how.

## Something's wrong

**Setup forgets the token, or sign-in loops back to the sign-in page.** You're on `http://` while `APP_URL` says
`https://`. Open the `https://` address, or use the SSH tunnel above.

**The setup page says the address doesn't match.** `APP_URL` is different from the address in your browser. Links in
emails use `APP_URL`, so fix it in `.env` and run `docker compose up -d`.

**Sign-in emails don't arrive.** Until SMTP works, every email is printed to the log instead. You can still sign in
by copying the link from `docker compose logs app`. Then fix SMTP under Settings → Email.
