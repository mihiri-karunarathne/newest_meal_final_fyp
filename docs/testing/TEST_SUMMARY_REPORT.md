# DietDesk Test Summary Report

Generated on branch `feat/testing-and-results-panel` without modifying any DietDesk application source file (`src/**`, `prisma/**`, root `package.json`, `next.config.ts`, `vercel.json`, `docker/**` are 100% identical to `main`).

## 1 Cycles

| Cycle | Release | Commit | Date (UTC) | Environment | Notes |
|---|---|---|---|---|---|
| **C1 (Baseline)** | `v1.0.0` | `7bbde68` | 2026-12-05 | Local Node.js / Vitest 3.2.7 (isolated git worktree) | Baseline commit immediately before `739b202` introduced Rs. budget limits, Schedule 1 substitutes, and `/kitchen-status`. |
| **C2 (Feature + Fix)** | `v1.1.0` | `3a4f5a4` | 2026-12-05 | Local Node.js / Vitest 3.2.7 (`feat/testing-and-results-panel`) | Full automated suite on current `v1.1.0`; verifies all budget/substitute/kitchen-status fixes and additive regression guarantees. |

Raw runner outputs are committed at `test-runs/C1/vitest-results.json` and `test-runs/C2/vitest-results.json`, collected deterministically via `npx tsx scripts/collect-test-results.ts`.

## 2 Totals

### By Cycle

| Cycle | Catalogue rows tracked | Executed (Pass + Fail) | Passed | Failed | Blocked | Not run (Owner manual) | Pass rate (executed) |
|---|---:|---:|---:|---:|---:|---:|---:|
| **C1 (`7bbde68`)** | 60 | 57 | 30 | 27 | 3 | 0 | **52.6%** |
| **C2 (`3a4f5a4`)** | 98 | 57 | 55 | 2 | 3 | 38 | **96.5%** |

*Cycle transition highlights:* **25 test cases genuinely transitioned `Failed → Passed`** between C1 and C2 (all fixed in commit `739b202`); **0 regressions** (`Passed → Failed`); **2 test cases remain `Failed → Failed`** (`NEW-PWA-01`, `NEW-PWA-02`, intentionally deferred in `v1.1.0`).

### By Test Level (Cycle C2)

| Level | Passed | Failed | Blocked | Not run |
|---|---:|---:|---:|---:|
| Unit | 37 | 0 | 0 | 0 |
| API | 11 | 0 | 0 | 1 |
| Integration | 5 | 0 | 3 | 0 |
| E2E | 2 | 0 | 0 | 6 |
| Non-functional | 1 | 2 | 0 | 0 |
| Manual (Demo TC-01..30 + PWA) | 0 | 0 | 0 | 31 |

*(Note: `TC-CAL-14` is counted under Non-functional Passed; 3 PostgreSQL trigger/reminder integration tests are recorded honestly as `Blocked` because local Docker Desktop was stopped during offline test execution.)*

## 3 Defects

Found: **5** · Fixed & Verified Closed: **4** · Open: **1** (details in `docs/testing/DEFECT_LOG.csv`).

- **DEF-001** (High · **Closed**, fix `739b202`, re-test C2 Passed): `v1.0.0` baseline lacked monthly/yearly Rs. budget evaluation and configurable `minRemainingRs` threshold (`NEW-LIM-01..08`, `NEW-LIM-14`).
- **DEF-002** (High · **Closed**, fix `739b202`, re-test C2 Passed): `v1.0.0` baseline lacked Diet Clerk `/limits` management UI and `/api/v1/limits` RBAC + audit route (`NEW-LIM-09..12`).
- **DEF-003** (Critical · **Closed**, fix `739b202`, re-test C2 Passed): `v1.0.0` baseline lacked Schedule 1 substitute suggestions and MO hard-block `422 ITEM_UNAVAILABLE` (`NEW-SUB-01..05`, `NEW-SUB-09`).
- **DEF-004** (Medium · **Closed**, fix `739b202`, re-test C2 Passed): `v1.0.0` baseline lacked read-only `/kitchen-status` dashboard and `GET /api/v1/kitchen-status` (`NEW-KIT-01..02`, `NEW-KIT-04..07`).
- **DEF-005** (Low · **Open**, re-test C2 Failed): Installable PWA manifest and service worker (`NEW-PWA-01`, `NEW-PWA-02`) not implemented — explicitly deferred by owner decision for `v1.1.0` ("no in this update").

## 4 Coverage

### Requirements with Passing Automated Tests (C2)
- **BR-5 & Circ. para 8.1 / 10.1 / 19**: Calculation engine worked example, two-order windows A & B, partial home meals (`V/ND`), milk veg vs egg days, confirmed donations + wastage cut, 1,500-patient precision (< 1 s) (`TC-CAL-01..14`, `NEW-REG-02`).
- **BR-3 & BR-13 & BR-14**: Paediatric age bands, HE 2-item check, TB fish restriction, Liquid 3-day check, ready-made meal packets, mixed mode, `withOther` validation (`TC-CAL-09`, `TC-CON-02..05`, `TC-OTH-01`).
- **BR-6.3, BR-6.4, BR-7.1, BR-8.3, BR-10.2, Circ. 7.5 & 11.1**: Monthly quantity limits + Procurement Board ref, separation of duties across all 4 controls, strict 8-role RBAC & MO/NO ward scoping (`TC-LIM-01`, `TC-SEP-01`, `TC-SEC-01..03`, `NEW-LIM-13`, `NEW-KIT-03`, `NEW-REG-03`).
- **Circular Forms & Email Privacy**: All 15 `REPORT_CATALOG` definitions, PDF/XLSX/CSV builders, supplier email no-patient-name rule, `INTERNAL_EMAIL_DOMAINS` guard, HTML escaping (`TC-RPT-01..02`, `TC-EML-01..03`, `NEW-REG-04..05`).
- **v1.1.0 Additions**: Monthly/yearly Rs. caps, configurable per-item `minRemainingRs`, `Decimal.js` precision, Schedule 1 substitute filtering/ranking, MO `422 ITEM_UNAVAILABLE` hard-block, `/limits` & `/kitchen-status` RBAC and read-only enforcement, additive Prisma schema check (`NEW-LIM-01..14`, `NEW-SUB-01..05,09`, `NEW-KIT-01..07`, `NEW-REG-06`).

### Uncovered / Pending Requirements
- **Live PostgreSQL triggers & E-01 reminder persistence** (`TC-DAY-01`, `TC-DAY-02`, `TC-REM-01`): Marked `Blocked` in C1/C2 due to local Docker Postgres being offline; run `npm run test:integration` once Docker Postgres is running.
- **Owner scripted browser demo & UI checks** (`TC-01`..`TC-30`, `NEW-SUB-06..08,10`, `NEW-KIT-08`): Prepared in `docs/testing/MANUAL_RESULTS.csv` with `Status = Not run` for owner execution.
- **PWA installability / offline fallback** (`NEW-PWA-01..05`): Deferred from `v1.1.0` (`DEF-005` Open).

## 5 Limits & Results Panel Verification

- **What was not tested**: Live SMTP delivery to external mail servers, live browser E2E flows against the production Vercel deployment, and PostgreSQL trigger tests while Docker Desktop was stopped.
- **Standalone Results Panel (`results-panel/`)**: Verified with Vitest (`6/6` tests passing), strict `tsc --noEmit`, and `vite build`. Reproduces the exact 30-day synthetic hospital means from `04_OUTCOME_CALCULATION_METHOD.md` §7:
  - **Dinner**: `82.4% → 87.4%`
  - **Breakfast**: `72.3% → 76.9%`
  - **Lunch**: `67.2% → 86.8%`
- **How to run the Results Panel locally**:
  ```bash
  cd results-panel
  npm install
  npm run dev
  ```
- **How to refresh results after running new tests or filling `docs/testing/MANUAL_RESULTS.csv`**:
  ```bash
  npx tsx scripts/collect-test-results.ts
  ```
