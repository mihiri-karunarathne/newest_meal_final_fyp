# 18 Deployment and Environment Guide

Goal: a hospital IT officer with basic Linux skills installs and updates the system with a few commands. Everything runs in Docker Compose on one server.

## Environments
| Env | Where | Data | Mail | Purpose |
|---|---|---|---|---|
| Development | Developer machine, `compose.dev.yml` | Seed + synthetic | Mailpit (captures all mail) | Build and test |
| Staging | Hospital server or VM, separate Compose project | Seed + synthetic, never real patients | Mailpit or test mailbox | Acceptance, training |
| Production | Hospital server (intranet), `compose.yml` | Real | Hospital SMTP | Live use |

## Server minimum (production)
4 vCPU, 8 GB RAM, 100 GB SSD, Ubuntu Server LTS (or any Linux with Docker Engine + Compose plugin), UPS-backed, static intranet IP and DNS name (e.g. `dietdesk.hospital.local`) [NEEDS INPUT].

## Containers
| Service | Image | Notes |
|---|---|---|
| `app` | built from `docker/Dockerfile` | Runs `prisma migrate deploy`, then `next start` |
| `worker` | same image, command `node dist/worker/index.js` | Exactly one replica; restart: always; heartbeat to DB every 30 s |
| `db` | postgres:16 | Volume `pgdata`; not exposed outside Docker network |
| `proxy` | caddy | TLS (internal CA or hospital certificate); only ports 80/443 exposed |
| `backup` | postgres:16 + cron script | Nightly encrypted dump to `/backups` and off-server target |
| `mailpit` | dev/staging only | |

## Environment variables (`.env`, never committed; `.env.example` committed)
| Variable | Example | Note |
|---|---|---|
| `DATABASE_URL` | postgresql://dietdesk:***@db:5432/dietdesk | |
| `APP_URL` | https://dietdesk.hospital.local | Used in email links |
| `AUTH_SECRET` | 32+ random bytes | `openssl rand -base64 32` |
| `APP_ENCRYPTION_KEY` | 32 random bytes (base64) | Encrypts SMTP password |
| `TZ` | Asia/Colombo | Containers' local time for logs; app logic still explicit |
| `BACKUP_PASSPHRASE` / `BACKUP_TARGET` | | Off-server copy |
| `SEED_DEMO_DATA` | false | true only in dev/staging |
SMTP settings are entered in the Setup screen (stored encrypted), not in `.env`.

## CI/CD (GitHub Actions or equivalent)
1. On push/PR: install → lint → typecheck → unit → integration (Postgres service) → build → E2E (Compose) → dependency audit → secret scan.
2. On tag `vX.Y.Z`: build image, tag, push to the registry the owner specifies [NEEDS INPUT], attach SBOM.
3. Deploy to staging automatically from tag; production deploy is **manual** and only after owner approval.

## Build
```bash
pnpm install --frozen-lockfile
pnpm build            # next build + worker bundle
docker build -f docker/Dockerfile -t dietdesk:VERSION .
```

## First installation (production)
```bash
git clone <repo> dietdesk && cd dietdesk
cp .env.example .env && nano .env          # fill secrets
docker compose -f docker/compose.yml up -d
docker compose -f docker/compose.yml exec app pnpm db:seed   # circular data only, no demo
```
Open `https://dietdesk.hospital.local` → first-run wizard creates the first Administrator and walks through setup (S-14).

## Database migrations
Applied automatically by `app` at start (`prisma migrate deploy`). Before every production update: backup runs automatically (`pre-deploy-backup.sh`). Destructive migrations require owner approval and a tested rollback script.

## Update
```bash
./scripts/update.sh vX.Y.Z    # backup → pull image → compose up -d → health check → print result
```
Schedule updates outside 06:00–14:30 (cut-offs and deliveries).

## Rollback
1. `./scripts/rollback.sh vPREVIOUS` (re-deploys previous image).
2. If the failed release ran migrations that changed data: restore the pre-deploy backup (`./scripts/restore.sh <file>`) — loses entries made after the backup; announce to users and re-enter from paper.
3. Record in CHANGELOG and KNOWN_ISSUES.

## Post-deploy smoke test
`/api/v1/health` all green · login as each role (staging) · Today shows next cut-off · test email from Setup · open one report PDF · worker heartbeat < 60 s.
