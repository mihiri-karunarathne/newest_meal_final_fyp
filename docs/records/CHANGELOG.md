# Changelog

## [1.0.0] - 2026-11-28

### Added
- Full Next.js 15 + React 19 + TypeScript + PostgreSQL 16 + Prisma implementation of DietDesk (MOH General Circular 01-21/2015).
- Pure deterministic `decimal.js` domain core (`src/domain/`) verified against the BR-5 worked example and TC-CAL-01..14.
- Complete PostgreSQL schema, immutability triggers (`Snapshot`, `SnapshotLine`, `AuditLog`), partial unique indexes, and `BR-14` `OTHER` CHECK constraints.
- Seed pipeline ingesting all CSV tables from `reference/seed_data/` plus Base Hospital demo fixture.
- All role screens: Login, Today, Ward Board + DietPanel, Diet Needed, Admit, Meal Check, Orders + Calc Trace, Approvals, Deliveries, Distribution, Donations, Special Situations, Reports, Setup + Two-Person Scale Verification, Times & Weekly Programme, Standby Meals.
- Shared PDF (`@react-pdf/renderer`), Excel (`ExcelJS`), and CSV report builders across all 15 circular forms.
- Nodemailer SMTP templates (`E-01`–`E-13`) with internal-domain enforcement and `EmailLog` tracking.
- `pg-boss` background worker (`src/worker/`) for cut-off freeze, watchdog recovery, reminders, and contract expiry alerts.
- Production Docker Compose stack (`app`, `worker`, `db`, `caddy`), backup/restore scripts, and GitHub Actions CI.
