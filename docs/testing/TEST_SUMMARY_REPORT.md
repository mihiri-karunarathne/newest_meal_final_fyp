# DietDesk Test Summary Report

Generated on branch `feat/testing-and-results-panel` without modifying any DietDesk application source file (`src/**`, `prisma/**`, root `package.json`, `next.config.ts`, `vercel.json`, `docker/**` are 100% identical to `main`).

## 1 Cycles

| Cycle | Release | Commit | Date (UTC) | Environment | Notes |
|---|---|---|---|---|---|
| **C1 (Baseline)** | `v1.0.0` | `7bbde68` | 2026-12-05 | Local Node.js / Vitest 3.2.7 (isolated git worktree) | Baseline commit immediately before `739b202` introduced Rs. budget limits, Schedule 1 substitutes, and `/kitchen-status`. |
| **C2 (Feature + Fix)** | `v1.1.0` | `3a4f5a4` | 2026-12-05 | Local Node.js / Vitest 3.2.7 | Full Vitest suite on `v1.1.0`; verifies all budget/substitute/kitchen-status fixes and additive regression guarantees. |
| **C3 (Full Regression + Live Playwright E2E)** | `v1.1.0` | `3a4f5a4` | 2026-12-05 | Vitest 3.2.7 + Playwright 1.65.2 Chromium against `https://newest-meal-final-fyp.vercel.app` | Complete regression combining Vitest + **15 live browser Playwright E2E tests** on the deployed Vercel app, with full-page PNG screenshots and `.webm` screen recordings embedded in the Results Panel. |

Raw runner outputs are committed at `test-runs/C1/vitest-results.json`, `test-runs/C2/vitest-results.json`, `test-runs/C3/vitest-results.json`, and `test-runs/C3/playwright-results.json`, collected deterministically via `npx tsx scripts/collect-test-results.ts`.

## 2 Totals

### By Cycle

| Cycle | Catalogue rows tracked | Executed (Pass + Fail) | Passed | Failed | Blocked | Not run (Owner manual) | Pass rate (executed) |
|---|---:|---:|---:|---:|---:|---:|---:|
| **C1 (`7bbde68`)** | 60 | 57 | 30 | 27 | 3 | 0 | **52.6%** |
| **C2 (`3a4f5a4`)** | 60 | 57 | 55 | 2 | 3 | 0 | **96.5%** |
| **C3 (`3a4f5a4` + Vercel E2E)** | 98 | 65 | 63 | 2 | 3 | 30 | **96.9%** |

*Cycle transition highlights:*
- **25 test cases genuinely transitioned `Failed → Passed`** between C1 and C2/C3 (fixed in commit `739b202`).
- **13 of 13 live deployed Playwright E2E feature tests passed** on `https://newest-meal-final-fyp.vercel.app` (`TC-01`, `TC-11`, `TC-14`, `TC-28`, `NEW-LIM-12`, `NEW-LIM-14`, `NEW-SUB-05`, `NEW-SUB-07`, `NEW-SUB-08`, `NEW-SUB-09`, `NEW-SUB-10`, `NEW-KIT-07`, `NEW-KIT-08`).
- **0 regressions** (`Passed → Failed`).
- **2 test cases remain `Failed → Failed`** (`NEW-PWA-01`, `NEW-PWA-02`, live HTTP 404 on `/manifest.webmanifest` and `/sw.js`, intentionally deferred in `v1.1.0`).

### Live Playwright E2E Evidence (`results-panel/public/e2e-evidence/`)
- **15 full-page PNG screenshots** (`results-panel/public/e2e-evidence/screenshots/<TestCaseId>.png`)
- **15 `.webm` screen recordings** (`results-panel/public/e2e-evidence/videos/<TestCaseId>.webm`)
- Embedded directly in the Results Panel under **Test results → Playwright E2E Evidence (15)** and inside every test case's side drawer.

## 3 Defects

Found: **5** · Fixed & Verified Closed: **4** · Open: **1** (details in `docs/testing/DEFECT_LOG.csv`).

- **DEF-001** (High · **Closed**, fix `739b202`, re-test C2/C3 Passed): `v1.0.0` baseline lacked monthly/yearly Rs. budget evaluation and configurable `minRemainingRs` threshold (`NEW-LIM-01..08`, `NEW-LIM-14`).
- **DEF-002** (High · **Closed**, fix `739b202`, re-test C2/C3 Passed): `v1.0.0` baseline lacked Diet Clerk `/limits` management UI and `/api/v1/limits` RBAC + audit route (`NEW-LIM-09..12`).
- **DEF-003** (Critical · **Closed**, fix `739b202`, re-test C2/C3 Passed): `v1.0.0` baseline lacked Schedule 1 substitute suggestions and MO hard-block `422 ITEM_UNAVAILABLE` (`NEW-SUB-01..05`, `NEW-SUB-07..09`).
- **DEF-004** (Medium · **Closed**, fix `739b202`, re-test C2/C3 Passed): `v1.0.0` baseline lacked read-only `/kitchen-status` dashboard and `GET /api/v1/kitchen-status` (`NEW-KIT-01..02`, `NEW-KIT-04..08`).
- **DEF-005** (Low · **Open**, re-test C2/C3 Failed): Installable PWA manifest and service worker (`NEW-PWA-01`, `NEW-PWA-02`) not implemented — explicitly deferred by owner decision for `v1.1.0` ("no in this update").

## 4 Coverage

### Requirements Verified Automatically (Vitest + Live Deployed Playwright E2E)
- **BR-5 & Circ. para 8.1 / 10.1 / 19**: Calculation engine worked example, two-order windows A & B, partial home meals (`V/ND`), milk veg vs egg days, confirmed donations + wastage cut, 1,500-patient precision (< 1 s) (`TC-CAL-01..14`, `NEW-REG-02`).
- **BR-3, BR-13, BR-14**: Paediatric age bands, HE 2-item check, TB fish restriction, Liquid 3-day check, ready-made meal packets, mixed mode, `withOther` validation (`TC-CAL-09`, `TC-CON-02..05`, `TC-OTH-01`).
- **RBAC & Separation of Duties (BR-6.4, BR-7.1, Circ. 7.5, Circ. 11.1)**: All 8 roles verified via unit RBAC + live Vercel browser logins (`TC-01`, `TC-11`, `TC-14`, `TC-SEC-01..03`, `TC-SEP-01`, `NEW-KIT-03`, `NEW-REG-03`).
- **Circular Forms & Email Privacy**: All 15 `REPORT_CATALOG` definitions, PDF/XLSX/CSV builders, live `/reports` verification (`TC-28`), supplier email no-patient-name rule, `INTERNAL_EMAIL_DOMAINS` guard (`TC-RPT-01..02`, `TC-EML-01..03`, `NEW-REG-04..05`).
- **v1.1.0 Budget Caps, Configurable Threshold, Schedule 1 Substitutes, & Kitchen Status**: Verified both in Vitest AND live in Chromium against Vercel (`NEW-LIM-01..14`, `NEW-SUB-01..05`, `NEW-SUB-07..10`, `NEW-KIT-01..08`, `NEW-REG-06`).

### Remaining Manual / Blocked Items
- **Live PostgreSQL triggers & E-01 reminder persistence** (`TC-DAY-01`, `TC-DAY-02`, `TC-REM-01`): Marked `Blocked` because local Docker Postgres was stopped during offline Vitest runs.
- **Scripted multi-event ward-day simulation demo** (`TC-02`..`TC-10`, `TC-12`..`TC-13`, `TC-15`..`TC-27`, `TC-29`..`TC-30`, `NEW-SUB-06`, `NEW-PWA-03..05`): Prepared in `docs/testing/MANUAL_RESULTS.csv` (`Status = Not run`) for owner execution.

## 5 Limitations

- **Synthetic outcome data.** Outcome figures come from 30 synthetic days (01–30 Dec 2025, 47 wards) generated by a simulation model, not hospital records. They show the expected direction and size of the effect, not measured savings. Clerk time and copying errors depend on assumptions A-2 to A-6.
- **Blocked tests.** 3 tests are blocked because they need a running PostgreSQL database that was not available for the cycle (`TC-DAY-01`, `TC-DAY-02`, `TC-REM-01`). They are not counted in the pass rate. To unblock: run `docker/compose.dev.yml` and re-run the integration suite.
- **Failed and deferred.** 2 tests fail because offline/PWA behaviour is deferred to a later release (`NEW-PWA-01`, `NEW-PWA-02`, `DEF-005`, open).
- **Manual tests not yet run.** 30 owner-run UI cases are `Not run` (see Test results, `Executor = Owner`). Planned date: `[owner to enter]`.
- **End-to-end environment.** Playwright ran against the live deployment `https://newest-meal-final-fyp.vercel.app` with seeded demo data; results may differ on a hospital server.
- **Not tested.** Usability with hospital staff; live hospital data; long-term use.
- **Diet recommendations.** DietDesk does not recommend diets; the Medical Officer prescribes (Circular para 7.5). Accuracy is reported for what the system calculates (ingredient calculation, diet codes, frozen counts, and Schedule 1 substitutes).

## 6 Commands to Re-run Everything

```powershell
# 1. Re-run live Playwright E2E suite against deployed Vercel app (captures fresh screenshots & .webm videos)
cd tests/e2e
npm install
npx playwright install chromium
npx playwright test

# 2. Re-collect Vitest + Playwright JSONs + videos into Results Panel data
cd ../..
npx tsx scripts/collect-test-results.ts

# 3. Launch standalone Results Panel (includes Playwright E2E Evidence gallery with screenshots & playable videos)
cd results-panel
npm install
npm run dev
```
