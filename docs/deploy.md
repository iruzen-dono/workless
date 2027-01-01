# Deploying Workless

Workless is a self-hosted workflow engine: one machine, one `docker compose` stack, one PostgreSQL.
There is no hosted tier — the repository is the product — and no multi-node story: this page covers a
single-node deployment behind your own TLS terminator.

## What you need

- a Linux host with Docker and Compose v2 (2 vCPU / 2 GB RAM / 20 GB disk is a comfortable floor for
  the whole stack);
- a domain name pointing at it;
- ports 8000 (API) and 3000 (UI) reachable by your reverse proxy — the proxy owns 80/443.

## 1. Get the source and the key

```bash
git clone https://github.com/iruzen-dono/workless.git
cd workless
git checkout v1.4.0            # a tag, not main
cp .env.example .env
php -r "echo 'APP_KEY=base64:'.base64_encode(random_bytes(32)).PHP_EOL;" >> .env
```

No PHP on the host? `APP_KEY` is `base64:` followed by 32 random bytes in base64:

```bash
echo "APP_KEY=base64:$(openssl rand -base64 32)" >> .env
```

`APP_KEY` is the only required variable — `docker compose` refuses to start without it. It decrypts
the stored workspace credentials: lose it and every credential reads back as an unreadable blob.

## 2. The domain, before the first build

Next inlines `NEXT_PUBLIC_*` at build time, so these belong in `.env` before `--build`, not after:

```dotenv
NEXT_PUBLIC_API_URL=https://workless.example.com/api
NEXT_PUBLIC_SITE_URL=https://workless.example.com
FRONTEND_URL=https://workless.example.com      # the backend builds invitation links from it
CORS_ALLOWED_ORIGINS=https://workless.example.com
```

Leave `CORS_ALLOWED_ORIGINS` out if you only use the web client on the same origin; add the desktop
origins when you point the app at the instance (`http://tauri.localhost`, `https://tauri.localhost`,
`tauri://localhost`).

## 3. Bring it up

```bash
docker compose up -d --build
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:8000/up   # 200
```

The stack is postgres, redis, a one-shot `migrate`, backend (php-fpm) behind nginx on :8000, a
`sandbox`, a queue-worker, the scheduler and the Next.js standalone server on :3000. `migrate` runs
first and the PHP services wait for it, so a fresh boot is immediately usable.

`migrate` seeds the **demo workspace** (`demo@workless.test` / `demo-workless`): a week of runs, one
failure, one pending approval. Take it over (sign in, rename it from Members) or rebuild it at will
(`docker compose exec backend php artisan workless:demo --fresh`). Do not leave the demo password on
an instance you open to others.

## 4. TLS in front

The compose publishes 8000 and 3000 on every interface. Keep them off the public one (firewall, or a
`docker-compose.override.yml` that binds `127.0.0.1`) and let your proxy speak TLS. With Caddy:

```
workless.example.com {
    handle /api/* {
        reverse_proxy 127.0.0.1:8000
    }
    handle {
        reverse_proxy 127.0.0.1:3000
    }
}
```

The live execution view (`/api/executions/{id}/stream`) is **server-sent events**: if you put a second
proxy in front, make sure it does not buffer that path (nginx: `proxy_buffering off;`). The compose
nginx already turns fastcgi buffering off for it.

## 5. Backups

```bash
make backup                  # or ./scripts/backup.sh
```

writes a `pg_dump -Fc` **and the `APP_KEY`** into `backups/` (0600) — restore the database under a
different key and every credential reads back as an unreadable blob, so the two files travel together.
`make restore FILE=…` stops the writers, restores, migrates and restarts. Full procedure:
[docs/operations.md](operations.md#backup-and-restore). Run it from `cron` or a systemd timer —
nothing in the stack schedules it for you.

## 6. Upgrades

```bash
make backup                                      # first
git fetch --tags && git checkout v1.5.0          # the tag you want
docker compose up -d --build                     # every service: they share a Dockerfile, not an image
```

`migrate` runs first and the rest wait for it. `migrate`, `backend`, `queue-worker` and `scheduler`
are **four images built from one Dockerfile** — `docker compose build backend` alone leaves the other
three on yesterday's code (the README says it again, it is the classic trap).

Rollback is the same move on the previous tag (`git checkout v1.4.0 && docker compose up -d --build`).
Migrations are forward-only: if the release you leave touched the schema, restore the backup rather
than counting on a down migration.

## 7. Keep it honest

- `GET /up` → 200 is the shallow check; `GET /api/metrics` is the one that tells the truth
  (`workless_up`, queue depth, and `workless_heartbeat_timestamp` — the scheduler's last tick).
- The six alerts worth arming, and what each means, are in
  [docs/operations.md](operations.md#six-alerts-and-what-each-one-means).
- `docker-compose.ops.yml` runs Prometheus + Alertmanager on the stack's own network with those
  alerts as code (`ops/prometheus/alerts.yml`). Alertmanager ships without an integration: the alerts
  are visible and nothing is pushed until you name a webhook.

## 8. What this is not

- **No hosted offering.** There is no SaaS to sign up for; if you want an instance, you run it.
- **Single node.** One PostgreSQL, one Redis, one compose project: no HA, no autoscaling. The queue is
  Redis + a worker container; run more `queue-worker` replicas if you must.
- **The `code` step stays off** (`WORKLESS_CODE_STEP_ENABLED=false`) unless every workflow author is
  trusted: the `sandbox` service is the boundary. `WORKLESS_CODE_STEP_VM_FALLBACK=true` runs it in the
  worker instead — that is not a boundary.
- **`WORKLESS_HTTP_ALLOW_PRIVATE=true` and `WORKLESS_DATABASE_RAW_QUERY=true` loosen every author's
  reach** (your LAN, every row). Only on a single-tenant instance.
- **Registration is open** (`POST /api/auth/register`, 10/h per IP) and no setting closes it today:
  gate the instance at the proxy, or share invitation links (Members → inviter).
