# Ductmap

A simple, friendly **public product map** for software teams: a roadmap of features and bugs, feature requests with voting, and a changelog. When an idea ships, everyone who asked for it gets an email.

Open source under the AGPL. Run it on your own server for free, or let us host it at [ductmap.com](https://ductmap.com).

![Ductmap's own public page: roadmap blocks for Backlog, Planned, In progress and Shipped](docs/images/public-page.png)

See it live on Ductmap's own board, [roadmap.ductmap.app](https://roadmap.ductmap.app).

## What you get

- **Roadmap:** features and bugs in Backlog, Planned, In progress and Shipped. Rename, recolour or hide any status.
- **Requests:** people suggest ideas and vote. Similar ideas show up while they type, so they vote instead of posting a duplicate. Your team gets an email for each new one, and can delete the ones that shouldn't be there.
- **Changelog:** posts linked to what shipped. Visitors subscribe by email or RSS.
- **Close the loop:** voters hear back when their idea is accepted, and again when it ships.
- **Your brand:** one colour generates the whole Material 3 palette, in light and dark.
- **AI assistants:** connect Claude Code, Cursor or any MCP client to triage requests, write changelog posts and adjust the board's settings. With your own Gemini key, the changelog composer drafts a post from what shipped.

## Self-host

You need a server with Docker and Docker Compose.

```sh
git clone https://github.com/maxzinko/ductmap.git
cd ductmap
# Change roadmap.example.com to your own address.
printf 'APP_URL=https://roadmap.example.com\nPOSTGRES_PASSWORD=%s\nPORT=127.0.0.1:3000\n' "$(openssl rand -hex 24)" > .env
docker compose up -d --build
```

Put a reverse proxy with HTTPS in front of port 3000 (with Caddy it's three lines), then get the setup token:

```sh
docker compose logs app | grep -A2 "setup token" | tail -1
```

Open your `APP_URL` and enter the token. The wizard checks the server, creates your owner account, sets up your board
and email, and you're live. The [install guide](docs/install.md) walks through every step.

The [docs](docs/README.md) cover the rest: [HTTPS with a reverse proxy](docs/reverse-proxy.md),
[email](docs/email.md), [GitHub and Google sign-in](docs/sign-in.md), [upgrades and backups](docs/upgrade-and-backup.md),
[every setting](docs/configuration.md) and [connecting AI assistants](docs/agents.md).

## Develop

Requires Node 22+ and Docker.

```sh
npm install
cp .env.example .env
npm run db:up        # Postgres on :5442 and Mailpit on :8035
npm run db:migrate
npm run db:seed      # the "Harbor" demo board
npm run dev          # http://localhost:3000
```

| Script | Does |
|---|---|
| `npm run lint` / `typecheck` / `test` / `build` | What CI runs |
| `npm run db:generate` | New migration after changing `src/db/schema.ts` |
| `npm run db:studio` | Browse the database |
| `npm run test:db` | Database tests (visitors, the outbox, billing, domains, the MCP server) on a throwaway database |

### How it fits together

- **Next.js 16** (App Router, Cache Components) and TypeScript.
- **Postgres** with Drizzle. Schema in [`src/db/schema.ts`](src/db/schema.ts), migrations in [`drizzle/`](drizzle/).
- **One app, many boards.** [`src/proxy.ts`](src/proxy.ts) sends each request to `/s/<host>`, and [`src/lib/board.ts`](src/lib/board.ts) finds the board for that host: a board's own domain, a cloud subdomain, or the only board on a self-hosted instance.
- **Public data** comes from cached read models in [`src/lib/public-data.ts`](src/lib/public-data.ts), refreshed per board when something changes.

What's planned next is on the [public roadmap](https://roadmap.ductmap.app). Ideas and bug reports are welcome there or
in [issues](https://github.com/maxzinko/ductmap/issues).

## License

[AGPL-3.0](LICENSE). You can use, change and self-host Ductmap freely. If you offer a modified version to others over a network, share your changes under the same licence.
