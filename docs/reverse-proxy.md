# Reverse proxy and HTTPS

The app speaks plain HTTP on port 3000. Put a reverse proxy in front of it to get HTTPS. All the examples below pass
on the `Host` the visitor opened and the visitor's IP in `X-Forwarded-For`.

Two settings in `.env` go with any proxy:

```sh
APP_URL=https://roadmap.example.com
PORT=127.0.0.1:3000
```

`APP_URL` with `https://` makes sign-in cookies HTTPS-only. `PORT=127.0.0.1:3000` lets only the proxy reach the
app. Don't skip that one. Ductmap rate-limits sign-in, confirmation codes and posting per visitor IP, and it reads
the IP from `X-Forwarded-For`. Your proxy writes that header. But if port 3000 is open to the internet, anyone can
connect straight to the app, send a made-up `X-Forwarded-For`, and get a fresh limit with every request.

Then `docker compose up -d`.

## Caddy

The least work: Caddy gets and renews the certificate itself. Point the domain's DNS at the server, then in
`/etc/caddy/Caddyfile`:

```caddy
roadmap.example.com {
	reverse_proxy 127.0.0.1:3000
}
```

`sudo systemctl reload caddy` and you're done. Caddy sets the forwarded headers on its own.

## nginx

With a certificate from certbot:

```nginx
server {
    listen 443 ssl http2;   # nginx 1.25.1+ prefers "listen 443 ssl;" plus "http2 on;", but accepts this
    server_name roadmap.example.com;

    ssl_certificate     /etc/letsencrypt/live/roadmap.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/roadmap.example.com/privkey.pem;

    # Logos can be up to 1 MB; leave room for the upload's wrapping.
    client_max_body_size 2m;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
}

server {
    listen 80;
    server_name roadmap.example.com;
    return 301 https://$host$request_uri;
}
```

## Traefik

If Traefik already runs in Docker on the server, attach the app to Traefik's network with a `compose.override.yaml`
next to `compose.yaml`. Compose reads it automatically.

```yaml
services:
  app:
    ports: !reset []
    networks: [default, traefik]
    labels:
      - traefik.enable=true
      - traefik.http.routers.ductmap.rule=Host(`roadmap.example.com`)
      - traefik.http.routers.ductmap.entrypoints=websecure
      - traefik.http.routers.ductmap.tls.certresolver=letsencrypt
      - traefik.http.services.ductmap.loadbalancer.server.port=3000
      # The app is on two networks; tell Traefik which one it can reach.
      - traefik.docker.network=traefik

networks:
  traefik:
    external: true
```

Change `traefik`, `websecure` and `letsencrypt` to the network, entrypoint and resolver names your Traefik uses.
`ports: !reset []` (Compose 2.24 or newer) removes the published port, so the app is only reachable through Traefik.

## Cloudflare

Cloudflare's proxy (the orange cloud) sits in front of your own proxy, so the request passes through two. Tell
Ductmap to take the visitor's IP from Cloudflare's header:

```sh
# .env
CLIENT_IP_HEADER=cf-connecting-ip
```

Anyone can send that header, so make sure requests can only reach your server through Cloudflare. Either use a
Cloudflare Tunnel (`cloudflared`), which needs no open ports, or let your firewall accept ports 80 and 443 only from
[Cloudflare's IP ranges](https://www.cloudflare.com/ips/). Careful with ufw: ports that Docker publishes skip ufw's
rules. Keep `PORT=127.0.0.1:3000`, and if your proxy runs in Docker too, filter in the cloud provider's firewall
instead.

Set Cloudflare's SSL/TLS mode to **Full (strict)**. Flexible mode talks plain HTTP to your server, and the Caddy and
nginx setups above answer that with a redirect to HTTPS, so the page never loads.

## A load balancer in front of the proxy

With two hops, say a cloud load balancer in front of nginx, the last `X-Forwarded-For` entry is the load balancer's
address, not the visitor's. Every visitor would share one rate limit. Fix it with `CLIENT_IP_HEADER`: name a header
that holds only the visitor's IP and that your outermost hop always overwrites, like `x-real-ip` if the load balancer
sets it. All the rate limits then read that header.

`TRUSTED_PROXIES` matters only for sign-in, which walks `X-Forwarded-For` from the end and skips the hops listed
there. If you rely on that instead of `CLIENT_IP_HEADER`, add the load balancer's addresses:
`TRUSTED_PROXIES=10.0.0.0/8,203.0.113.0/24`. The default skips private networks.

With a single proxy on the same machine, which covers the Caddy, nginx and Traefik setups above, you need neither.
