# DietDesk — Hospital Diet & Meal Management System

**Live Web App:** https://newest-meal-final-fyp.vercel.app  
Full-stack web application implementing **Sri Lanka Ministry of Health General Circular 01-21/2015** (*Supply of Diets to Patients and Minor Employees in Medical Institutions*).

## Architecture & Technology Stack

- **Web App & API**: Next.js 15 (App Router), React 19, TypeScript (`strict: true`), Tailwind CSS
- **Typography & Theme**: Self-hosted Atkinson Hyperlegible (`@fontsource/atkinson-hyperlegible`), Ward Green & Turmeric design tokens, automatic + toggleable Light/Dark mode, WCAG 2.2 AA focus & target sizing
- **Database**: PostgreSQL 16 + Prisma ORM + DB-level immutability triggers (`Snapshot`, `SnapshotLine`, `AuditLog`) and `CHECK` constraints (`BR-14`)
- **Domain Core**: Pure deterministic TypeScript engine (`src/domain/`) using `decimal.js` with exact reproduction of the **BR-5 worked example**
- **Background Worker**: `pg-boss` (`src/worker/`) for cut-off freeze, watchdog recovery, 15-minute MO diet reminders (`E-01`), and standby contract expiry warnings (`E-06`)
- **Documents & Reports**: Shared server-side builders (`@react-pdf/renderer`, `ExcelJS`, UTF-8 CSV) for all 15 circular forms (Health 31, 31 A, 32, 32 A, 730 A, 945, 202/893, Sch. 16 CR book, distribution chart, ward meal check log, special situations, donations, supplier statement)
- **Email**: Nodemailer SMTP with `E-01`–`E-13` HTML/text templates, attachment SHA-256 logging, internal-domain allow-list for patient-level reports, and Mailpit for local development
- **Security**: Argon2id password hashing, 5-attempt lockout, 8-hour DB-backed HttpOnly sessions, server-side RBAC + ward scoping, separation of duties (submitter ≠ approver, receiver ∉ {submitter, approver}, 2-person scale verification), append-only audit log

## Quick Start (Local Development with Docker)

```bash
# 1. Install dependencies
npm install

# 2. Copy environment file
cp .env.example .env

# 3. Start PostgreSQL 16 (port 5439) and Mailpit (SMTP 1025, Web UI http://localhost:8025)
docker compose -f docker/compose.dev.yml up -d

# 4. Push schema, apply PostgreSQL integrity triggers, and seed circular + demo data
npx prisma db push
cat prisma/triggers.sql | docker exec -i dietdesk-db-dev psql -U dietdesk -d dietdesk
npm run db:seed

# 5. Start Next.js app (http://localhost:3000) and background worker
npm run dev
# In another terminal:
npm run worker:dev
```

## Demo Staff Accounts (Password: `DietDesk2026!`)

| Role | Username | Name | Landing Screen |
|---|---|---|---|
| Diet Clerk | `clerk.silva` | K. Silva | `/today` |
| Medical Officer | `dr.fernando` | Dr. A. Fernando | `/ward` |
| Nursing Officer | `no.kumari` | N.O. S. Kumari | `/ward` |
| Approving Officer | `dr.wijesinghe` | Dr. R. Wijesinghe | `/approvals` |
| Kitchen / Receiving | `kitchen.herath` | M. Herath | `/deliveries` |
| Administrator | `admin` | IT Admin | `/setup` |

## Testing & Verification

```bash
npm run typecheck          # TypeScript strict check
npm run test:unit          # Pure domain core tests (BR-5 worked example, TC-CAL-01..14, TC-CON-02..05)
npm test                   # Full unit + PostgreSQL integration suite
npm run build              # Production Next.js + worker build
```

## Web Hosting (Vercel + Neon PostgreSQL — Auto-Deploy on GitHub Push)

1. Create a free PostgreSQL 16 database on [Neon](https://neon.tech) (or add the Neon integration inside Vercel) and copy its `DATABASE_URL`.
2. Import this GitHub repository (`mihiri-karunarathne/newest_meal_final_fyp`) in [Vercel](https://vercel.com/new).
3. Add the environment variables (`DATABASE_URL`, `AUTH_SECRET`, `APP_ENCRYPTION_KEY`, `CRON_SECRET`, `SEED_DEMO_DATA=true`, and your SMTP variables).
4. Click **Deploy** — `scripts/vercel-build.mjs` automatically runs `prisma generate`, syncs the schema, applies PostgreSQL immutability triggers, seeds MOH Circular 01-21/2015 data on first deploy, and builds Next.js.
5. Every future `git push origin main` automatically rebuilds and updates the live web app for all users.

## Documentation & Records

- Complete build specifications: `docs/01_project_definition/` – `docs/07_agent_management/`
- Agent records & handover: `docs/records/`
- Role quick guides: `docs/user-guides/`
- Seed CSVs from MOH Circular 01-21/2015: `reference/seed_data/`
