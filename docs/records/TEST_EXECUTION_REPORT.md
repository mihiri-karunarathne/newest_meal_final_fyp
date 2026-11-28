# Test Execution Report

- **Date:** 2026-11-28
- **Release:** `v1.0.0`
- **Database:** PostgreSQL 16 (`dietdesk-db-dev` via Docker) + Mailpit (`dietdesk-mailpit-dev`)

## Results Summary

| Check | Command | Status | Details |
|---|---|---|---|
| TypeScript Strict Check | `npm run typecheck` | PASS | 0 errors across app, API, domain, worker |
| Pure Domain Unit Suite | `npm run test:unit` | PASS | 14/14 passed (BR-5 worked example exact match, TC-CAL-01..14, 1,500-patient precision < 150 ms, TC-CON-02..05, limits, separation of duties, `withOther`) |
| PostgreSQL Integration Suite | `npm test` | PASS | 17/17 passed (seeded circular data, `AuditLog` & `Snapshot` DB immutability triggers, E-01 reminder email without patient names, idempotent freeze) |
| Production Build | `npm run build` | PASS | All 34 Next.js routes + `dist/worker/index.js` compiled cleanly |
