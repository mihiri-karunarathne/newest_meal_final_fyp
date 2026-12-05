# Changelog

## [1.1.0] - 2026-12-05

### Added
- Monthly & yearly Rs. money limits and minimum remaining Rs. block threshold on `MonthlyLimit` (nullable, backwards-compatible).
- Pure domain availability and Schedule 1 substitute suggestion engine (`src/domain/item-availability.ts`) with full unit test coverage.
- Diet Clerk & Admin **Budget & limits** page (`/limits`, `GET/PUT /api/v1/limits`) with live MTD/YTD spent, remaining Rs., status badges, and Schedule 1 substitutes.
- Medical Officer **hard block** (no override when funds are unavailable) in `DietPanel` and `PUT /api/v1/patients/[id]/diet` (`422 ITEM_UNAVAILABLE`) with clickable Schedule 1 substitute suggestions (e.g. Apple → Guava / Pears).
- Remaining Rs. budget and Schedule 1 substitute suggestions shown on Diet Clerk `/orders` screen.
- Diet Clerk read-only **Kitchen status** dashboard (`/kitchen-status`, `GET /api/v1/kitchen-status`) showing ingredient receipts, Shortage Register (Health 945), meal prep/distribution chart, donations confirmation, and ward meal checks.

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
