# IMD PICKS backend: self-hosted Docker Compose package

Everything the website needs beyond the static export, on **one separate Ubuntu VPS** you control. Nothing was
provisioned or hosted by this work, and IMD agent #1927 and its server were not touched.

## Services (`deploy/docker-compose.yml`)

| Service | What it runs | Health check |
|---|---|---|
| `indexer` | Indexer + keeper + verified report archive + read-only API (`web/server/indexer.ts`): follows the deployed escrow from block 26,517,914, archives and hash-checks every report file, attests/settles/refunds when the verifier key is present, tops refunds up from the reserve when eligible | `GET /health` (503 when stale) |
| `ingest` | Sports ingestion (`web/server/knowledge/ingest.ts`): schedules, odds and results for UFC, NHL, NBA, NFL, MLB, tennis and football every 15 min, with provenance | `GET /k/health` |
| `learner` | Learning engine (`web/server/learn.ts`): settles frozen predictions against ingested results and scores models on paired rows, hourly (ingest also runs it after each pass; both are idempotent) | process alive |
| database | SQLite (`node:sqlite`, WAL) at `/data/knowledge.db` plus the indexer's atomic JSON state at `/data/indexer/state.json`, on the named volume `data` | via the services above |
| `monitor` | Polls every health endpoint each minute, writes `/status.json`, posts to `ALERT_WEBHOOK_URL` on every state change (`deploy/scripts/monitor.mjs`) | status file fresh |
| `backup` | Daily consistent snapshot (SQLite `VACUUM INTO` + state + report archive) to the `backups` volume, kept 14 days (`deploy/scripts/backup.mjs`) | an archive under 2 days old |
| `caddy` | HTTPS (Let's Encrypt, automatic renewal), HSTS, read-only routing; only ports 80/443 are published | admin API |
| `autoheal` | Restarts any container whose health check fails | – |

Every service has `restart: unless-stopped`, log rotation (5 × 10 MB), a read-only root filesystem, no Linux
capabilities and `no-new-privileges`. Containers run as the unprivileged `node` user.

## One-command installation (fresh Ubuntu 22.04 / 24.04 VPS)

1. Point a DNS name (for example `archive.yourdomain.tld`) at the VPS.
2. Run, as root:

```bash
curl -fsSL https://raw.githubusercontent.com/identity-md-launches/launch-3500-imd-picks-complete/main/deploy/install.sh \
  | sudo ARCHIVE_DOMAIN=archive.yourdomain.tld ACME_EMAIL=you@yourdomain.tld bash
```

It installs Docker and Compose from Ubuntu's repositories, enables unattended security upgrades, allows only
SSH/80/443 in ufw, checks the source out to `/opt/imd-picks`, writes `deploy/.env` (mode 600) from
`deploy/.env.example`, creates an empty `deploy/secrets/keeper_key`, builds and starts everything and waits for
`/health`. Re-running it upgrades in place. `DRY_RUN=1 bash deploy/install.sh` prints every step without running it.

3. Keeper (optional, operator only): the escrow accepts attestations only from its immutable verifier
   `0x3322e6dd06ade8377f1f1bcb766f6133d7b64d69`. Its owner places that key on the server themselves —
   `sudo install -m 600 /dev/stdin /opt/imd-picks/deploy/secrets/keeper_key` and paste, then
   `docker compose -f /opt/imd-picks/deploy/docker-compose.yml restart indexer`. Never send it to anyone. Without it the
   backend is read-only: it indexes and archives, but deliveries are not attested and become refundable after 6 hours.
4. Connect the site: rebuild it with `VITE_IMD_ARCHIVE_URL=https://archive.yourdomain.tld` (report fallback and
   latency feed), commit `dist/`.

## Configuration templates

- `deploy/.env.example`: every variable, documented; the deployed addresses and start block are pre-filled.
- `deploy/secrets/keeper_key`: created empty by the installer; the only secret. It is not in the repository.
- `deploy/caddy/Caddyfile`: HTTPS, security headers, `405` for anything but GET/HEAD, `/accounting` refused.

## Operations

- Status: `docker compose -f /opt/imd-picks/deploy/docker-compose.yml ps`, `… logs -f indexer`, `https://<domain>/status.json`.
- Upgrade: re-run `install.sh` (or `git pull && docker compose … up -d --build`).
- Off-site backups: copy `/var/lib/docker/volumes/imd-picks_backups/_data/*.tar.gz` elsewhere (for example a nightly
  `rsync` or `rclone` job to object storage). The package keeps local copies only.
- Restore: `docker compose … stop`, extract an archive into the `data` volume
  (`tar -xzf imd-picks-<time>.tar.gz -C /var/lib/docker/volumes/imd-picks_data/_data`), `docker compose … up -d`. The
  indexer resumes from its saved cursor; it can also rebuild from block 26,517,914 with an empty state.

## Estimated costs (estimates, check current prices before ordering)

| Item | Estimate |
|---|---|
| VPS, 2 vCPU / 2–4 GB RAM / 40 GB disk (Hetzner CX22-class, or a 2 GB DigitalOcean/Vultr/Linode droplet) | about US$5–12 per month |
| Domain name, if you have none | about US$10–15 per year |
| Ethereum RPC | US$0 on the public endpoint; free tiers of keyed providers cover 30-second polling |
| Keeper gas per settled order (`verifyDelivery` ≈ 82k + `settle` ≈ 201k gas, fork-measured) | ≈ 283k gas: 0.00028 ETH at 1 gwei, 0.0014 ETH at 5 gwei |
| Refund transaction (≈ 127k gas), sent by the customer or the keeper | 0.00013 ETH at 1 gwei |
| Off-site backup storage | cents per month |
| Alerts (Slack/Discord/ntfy webhook), TLS certificates | US$0 |

## What was tested here (`docs/validation/backend-check-results.txt`)

Docker is not installed on the build machine, so **`docker compose build/up` and the installer's real run were not
executed**. What ran: the compose file parses (7 services, restart policy and health check on each); the indexer ran
read-only against Ethereum Mainnet with the deployed escrow and reserve (both verified at start), indexed to the head
block and served `/health` 200, `/accounting` 403 and `POST` 405; ingestion ran one live pass (103 events across the
leagues); the learner ran one pass; the monitor detected a healthy and a down endpoint; a backup archive was written
and restored with SQLite `integrity_check = ok`; `install.sh` passed `bash -n` and a full `DRY_RUN=1`.
