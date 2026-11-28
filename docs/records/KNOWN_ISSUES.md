# Known Issues & Open Owner Questions

## Open Owner Questions (Safe Temporary Defaults Active)

All 18 circular & operational open questions from `docs/07_agent_management/ASSUMPTIONS_AND_OPEN_QUESTIONS.md` (`Q-01`–`Q-18`) remain tracked with safe defaults:
- **Q-01–Q-08**: Seeded circular scales are marked `TRANSCRIBED_VERIFY` or `NEEDS_INPUT` (`Corn piece` excluded from calculation until verified). Go-live requires two-person sign-off on `/setup` → **Diet scales**.
- **Q-10–Q-14**: Production hostname, TLS certificates, off-site backup target, and target hospital ward/bed list should be confirmed before production deployment.
- **Q-16–Q-18**: Defaults follow v1.1 rules (missing diet at cut-off = not ordered; reminders to ward MOs only; approvals in-app only).

## P2 / Follow-up Items

- **Minor employees' marking screen (`/employees`)**: Schema (`Employee`, `EmployeeApplication`, `EmployeeDietMark`), seed data, and Schedule 15 scale lines are implemented; dedicated Overseer daily marking UI is queued for v1.1.
- **Sinhala / Tamil UI translations (`si.json`, `ta.json`)**: `src/i18n/en.json` established; Sinhala and Tamil locale strings ready to populate when approved by hospital committee.
- **Playwright full browser E2E suite**: Domain and PostgreSQL integration suites are automated in CI; Playwright E2E journeys J-1..J-11 can be added once staging credentials are provisioned.
