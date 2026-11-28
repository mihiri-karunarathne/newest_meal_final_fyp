# 19 Operations and Maintenance Guide

Written for the hospital IT officer and the system Administrator.

## Daily
| Time | Check | How |
|---|---|---|
| 07:05 | Lunch window froze (two-order mode) | Admin banner / `/api/v1/health` lastFreeze |
| 12:05 | Main window froze | Same |
| 12:30 | All supplier emails Sent or Phoned | Reports → Email log |
| Any | Banners for failures | Top of screen for Clerk/Admin |
The system emails the Administrator automatically if a freeze is late or recovered (E-04), or for health warnings such as worker stopped, disk full or backup failed (E-05). See 13A.

## Monitoring
- `/api/v1/health`: database, worker heartbeat age, last freeze per window, last SMTP success.
- Optional: Uptime Kuma (free) on the same server polling `/health` every minute with alert to the IT officer's email.
- Disk space alert at 80 % (backup script checks and emails).

## Error monitoring and logs
- Logs: `docker compose logs app worker --since 1h`. JSON format; search by `requestId` shown in user error messages.
- Log rotation: Docker `json-file` with `max-size=20m, max-file=10`.
- Optional self-hosted error tracker (GlitchTip, free) if the hospital wants dashboards [NEEDS INPUT].

## Backup and recovery
- Nightly 01:00 encrypted `pg_dump` → `/backups` (30 daily, 12 monthly) + off-server copy.
- Pre-deploy backup on every update.
- **Monthly restore test** into staging: `./scripts/restore.sh latest --target staging`, open app, check yesterday's orders exist. Record result in the operations log.

## Troubleshooting
| Symptom | Likely cause | Fix |
|---|---|---|
| "Order closes" passed, no order | Worker stopped | `docker compose restart worker`; watchdog runs recovery freeze automatically; check banner says "recovered" |
| Supplier says no email | SMTP failure or spam folder | Email log → status; Resend; ask supplier to allow sender; phone order meanwhile |
| User locked out | 5 failed logins | Wait 15 min or Admin → Users → Unlock / reset password |
| Wrong quantity suspected | Data or scale issue | Open line → "How was this worked out?"; compare with schedule; report with order number |
| Slow pages | Disk full / heavy report | Check disk; run reports outside 11:00–13:00 |
| Clock wrong | Server time drift | Enable NTP (`timedatectl set-ntp true`) — cut-offs depend on correct time |

## Maintenance procedures
- New staff: Admin → Users → Add; assign roles and wards; first login forces password change.
- Staff leaving: Deactivate (never delete).
- New price list / monthly limits: Admin enters per procurement decision; effective date set.
- New weekly programme: Admin enters on FMC decision; PDF emailed automatically to the distribution list.
- New circular version: Admin imports (P2) → second person confirms → effective date.

## Special situations (v1.1)
- Keep at least one active standby meal arrangement. The system warns the Administrator 30 days before a contract's `validTo`.
- Twice a year: run a drill in staging — declare a situation, produce the ready-made order, check the vendor email content with the vendor.
- During a real situation: confirm vendor capacity by phone on day 1; review the Ward Meal Receipt Log daily for differences.

## Dependency updates
Monthly: `pnpm outdated` / `pnpm audit` in a branch → full CI → staging → production via update script. Security fixes: within 7 days for high/critical. PostgreSQL minor updates quarterly; major only with tested migration.

## Disaster recovery
| Scenario | Target | Steps |
|---|---|---|
| Server failure | Restore within 4 h (RTO), lose ≤ 24 h (RPO) [NEEDS INPUT: confirm targets] | New server → install Docker → clone → `.env` from sealed copy → restore latest off-server backup → start → smoke test |
| Data corruption | Same | Restore last good backup into staging, verify, then production |
| Extended outage | — | Paper fallback (08_WORKFLOW §5): daily 06:00 PDF pack of diet sheets and last order emailed to the clerk; re-enter afterwards with "Late entry" flag |

Keep a sealed printed copy of: `.env` secrets, backup passphrase, admin recovery procedure — held by two named officers.
