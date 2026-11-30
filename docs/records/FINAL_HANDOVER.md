# Final Handover — DietDesk v1.0.0

- **Live Hosted URL (Vercel + Neon PostgreSQL):** https://newest-meal-final-fyp.vercel.app
- **GitHub Repository (auto-deploys on push to `main`):** https://github.com/mihiri-karunarathne/newest_meal_final_fyp

## What Was Built

A full-stack Next.js 15 + React 19 + TypeScript + PostgreSQL 16 + Prisma + pg-boss application implementing **MOH General Circular 01-21/2015** without paper:

1. **Ward Operations (MO & NO)**: Ward Bed Board (`/ward`), Diet slide-over panel with live circular diet codes (`V`, `V/2`, `V/N`, `V/D`, `V/ND`, `ND`), Paediatric age-band suggestions, High Energy >= 2 item validation, Extras (Health 32), Patient Admission (`/admit`), Discharge with mandatory `Other` specification, and Ward Meal Check (`/meal-check`).
2. **Day Control & Automated Ordering (Diet Clerk)**: Signature Day Strip (`/today`), ward confirmation, MO diet reminders (`E-01` without patient names), idempotent cut-off freeze into immutable snapshots, raw provisions order calculation (`/orders`, Health 730 A) with supplier grouping, monthly limit (CR Book) checks, and line-by-line **"How was this worked out?"** trace modal.
3. **Approval & Dispatch (Approving Officer)**: Dedicated Approval queue (`/approvals`) sorting Urgent ready-made & emergency orders first, enforcing separation of duties (`approver ≠ submitter`), returning with categorised reasons, and automatically emailing each supplier only its own items with PDF + Excel attached (`E-11`, `E-12`).
4. **Kitchen & Receiving**: Blank-by-default Delivery receipt (`/deliveries`) enforcing separation of duties (`receiver ∉ {submitter, approver}`), automatic Shortage Register (Health 945), Distribution Chart (`/distribution`), and two-step Donations (`/donations` — clerk records, kitchen confirms, Letter of Appreciation PDF).
5. **Special Situations & Ready-Made Meals (v1.1)**: Standby meal arrangements (`/standby`), Special Situation declaration (`/situation`) with persistent hospital-wide banner, automatic packet calculation, unmapped patient handling (e.g. Liquid diet), and mixed-mode exclusion from raw orders.
6. **Reports, Email & Administration**: All 15 circular reports (`/reports`) with PDF, Excel, CSV, and Email (`E-13` with internal-domain privacy protection for patient-level forms), Setup checklist & two-person scale verification (`/setup`), and Times & Weekly Programme (`/settings`).

## How to Run Locally

```bash
docker compose -f docker/compose.dev.yml up -d
npm install
npx prisma db push
cat prisma/triggers.sql | docker exec -i dietdesk-db-dev psql -U dietdesk -d dietdesk
npm run db:seed
npm run dev
```
Open `http://localhost:3000` (Mailpit inbox at `http://localhost:8025`).

## Production Deployment

Production deployment requires owner approval (`20_MASTER_AI_AGENT_INSTRUCTIONS.md` §3). Ready-to-use manifests are provided in `docker/Dockerfile`, `docker/compose.yml`, `docker/Caddyfile`, `scripts/backup.sh`, and `scripts/restore.sh`.
