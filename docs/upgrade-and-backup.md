# Upgrades and backups

## Back up

Everything lives in two Docker volumes: `db` (Postgres) and `uploads` (logos and images). Back up both. Run these
from the folder with `compose.yaml`:

```sh
# The database, as SQL. --clean lets you restore it over an existing database.
docker compose exec -T db pg_dump -U ductmap --clean --if-exists ductmap | gzip > ductmap-$(date +%F).sql.gz

# Uploaded images.
docker compose run --rm --no-deps --user root -v "$PWD":/backup --entrypoint tar app czf /backup/uploads-$(date +%F).tgz -C /app/uploads .
```

A backup on the same disk doesn't survive the disk. Copy the files somewhere else: another server, S3, Backblaze B2.
[restic](https://restic.net) and [rclone](https://rclone.org) both do this well.

To back up every night at 03:00, add a line with `crontab -e`:

```cron
0 3 * * * cd /srv/ductmap && docker compose exec -T db pg_dump -U ductmap --clean --if-exists ductmap | gzip > backups/ductmap-$(date +\%F).sql.gz
5 3 * * * cd /srv/ductmap && docker compose run --rm --no-deps --user root -v "$PWD/backups":/backup --entrypoint tar app czf /backup/uploads-$(date +\%F).tgz -C /app/uploads .
```

(`/srv/ductmap` is wherever you cloned Ductmap; make the `backups` folder first. Cron needs `%` written as `\%`.)

If you set `AUTH_SECRET` in `.env`, keep a copy of `.env` with your backups. The passwords and API keys saved in
Settings are encrypted with it, and a restored database can't read them without it.

## Restore

Restore into an empty database, so nothing from a newer version is left behind:

```sh
docker compose stop app
docker compose exec -T db psql -U ductmap -d postgres -c "drop database if exists ductmap with (force)" -c "create database ductmap owner ductmap"
gunzip -c ductmap-2026-11-18.sql.gz | docker compose exec -T db psql -q -v ON_ERROR_STOP=1 -U ductmap ductmap > /dev/null
docker compose run --rm --no-deps -v "$PWD":/backup --entrypoint tar app xzf /backup/uploads-2026-11-18.tgz -C /app/uploads
docker compose start app
```

On a new server, first run `docker compose up -d db` so Postgres exists, then the lines above, then
`docker compose up -d`.

## Upgrade

Back up first. Then:

```sh
git pull
docker compose up -d --build
```

The app updates the database schema when it starts, before it takes requests. The log says
`[ductmap] Database is up to date.` when that's done. `/admin/health` shows the version you're on.

Read the release notes before a version that changes the first number (1.x to 2.x). Going back to an older version
after its schema update isn't supported. Restore the backup you made before upgrading instead.

### Using the published image

Releases are also published as a Docker image, so the server doesn't have to build anything. Add this to `.env`:

```sh
DUCTMAP_IMAGE=ghcr.io/maxzinko/ductmap:0.1
```

`0.1` follows the latest 0.1.x release. Use `0.1.0` to stay on an exact version, or `latest` for the newest. Then
upgrade with:

```sh
git pull               # keeps compose.yaml in step with the image
docker compose pull app
docker compose up -d
```

Leave out `--build` once you use the image. With it, Compose builds from your checkout and gives the result the
image's name.

## Moving to a new domain

1. Change `APP_URL` in `.env` and run `docker compose up -d`.
2. Update the domain in your reverse proxy.
3. If you use GitHub or Google sign-in, change the callback URLs in those apps too ([sign-in.md](sign-in.md)).

Links in emails already sent keep the old address, so keep a redirect from the old domain for a while.
