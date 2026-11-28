# 17 Quality and Acceptance Plan

The application is ready only when every item below is true and evidenced in `TEST_EXECUTION_REPORT.md`.

## Module acceptance
| Module | Accepted when |
|---|---|
| Patients | PAT-01..05 pass; duplicate BHT and occupied bed handled |
| Diets | DIT-01..10 pass; only MO can save; codes match BR-2.4 for all 5 variants × half × home combinations |
| Day control | DAY-01..06 pass; freeze automatic and recoverable; snapshot immutable |
| Orders | ORD-01..09 pass; BR-5 worked example exact; no unapproved dispatch possible |
| Receiving | REC-01..04 pass; separation enforced |
| Kitchen | KIT-01..03 pass (donations two-step; no leftovers) |
| Email catalogue (v1.3) | EML-01..05 pass; previews in `email-previews.html` reviewed by the hospital |
| Other options (v1.2) | OTH-01..02 pass on every list with Other |
| Reports | All P1 reports in PDF/XLSX/CSV + email; printed forms reviewed by the hospital clerk |
| Settings | SET-01..10 pass; first-run wizard completes from empty database |
| Audit | Every listed action produces an entry (automated check) |
| Diet reminder (v1.1) | REM-01..05 pass; no names in email |
| Ward meal check (v1.1) | WMC-01..06 pass |
| Special situations (v1.1) | CON-01..10 pass; no duplicate ordering; approval enforced |
| Employees (P2) | EMP-01..04 pass (required before paper replacement, not for first release) |

## Feature completion
A feature is complete when: implemented to its requirement IDs; unit + integration + E2E tests pass; UI matches 09/10 and prototype; strings in i18n files; accessible; documented in the user guide; traceability matrix updated.

## Test pass criteria
- 100 % of P1 test cases pass; 0 open Critical/High defects.
- Coverage: domain ≥ 95 %, overall ≥ 80 %.
- Role matrix tests 100 %.

## Code quality
Typecheck, lint, format clean; no `any`/ts-ignore without justification; dependency audit no high/critical; DECISION_LOG up to date.

## Performance thresholds
Freeze + calculation for 1,500 patients < 10 s · role landing pages < 2 s p95 (100 concurrent users) · report PDF < 5 s · supplier emails queued < 10 s after approval.

## Security
15_SECURITY checklist complete; ZAP baseline no high; secrets not in repo (gitleaks); backups encrypted and restore tested.

## Accessibility
WCAG 2.2 AA on S-01…S-17; axe no serious/critical; keyboard-only run of J-1, J-3, J-4; Lighthouse a11y ≥ 95.

## Usability
Each role's main task ≤ 3 screens (measured in E2E step count). Plain-language review of all messages. One-page quick guide per role produced (`docs/user-guides/*.pdf`).

## Data readiness (hospital)
- Seeded scales verified by two people (BR-10.2).
- All [NEEDS INPUT] items in `ASSUMPTIONS_AND_OPEN_QUESTIONS.md` answered or explicitly accepted by the owner.
- Real wards, beds, users, suppliers, prices, limits entered.

## Final release approval
1. All criteria above met.
2. Staging deployment verified with seeded data (smoke test checklist in 18).
3. Owner reviews `FINAL_HANDOVER.md` and gives explicit approval for production.
4. Recommended: supervised parallel run with paper process before paper is withdrawn (Thesis §7.5.1), with approval from the hospital and Ministry.
