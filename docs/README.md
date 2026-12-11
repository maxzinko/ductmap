# Ductmap docs

Running Ductmap on your own server.

1. [Install](install.md): Docker Compose, the setup wizard, first checks.
2. [Reverse proxy and HTTPS](reverse-proxy.md): Caddy, nginx, Traefik, Cloudflare.
3. [Email](email.md): SMTP providers, getting into inboxes, how the queue works.
4. [Sign-in with GitHub and Google](sign-in.md): creating the OAuth apps.
5. [Upgrades and backups](upgrade-and-backup.md): back up, restore, upgrade, move to a new domain.
6. [Configuration](configuration.md): every environment variable.
7. [AI agents](agents.md): connecting Claude Code, Cursor and other assistants through the MCP server.

Stuck? Open an issue at https://github.com/maxzinko/ductmap/issues with what `/admin/health` shows and the end of
`docker compose logs app`.
