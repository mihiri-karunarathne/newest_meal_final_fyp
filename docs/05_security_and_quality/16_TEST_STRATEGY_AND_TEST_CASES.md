# 16 Test Strategy and Test Cases

## Levels
| Level | Tool | Scope | Gate |
|---|---|---|---|
| Unit | Vitest | `src/domain/*` — every business rule BR-1…BR-10 | 95 % coverage domain |
| Integration | Vitest + real PostgreSQL (Compose) | Services + repositories + DB triggers + jobs | All pass |
| API | Vitest (supertest-style) | Every endpoint × allowed and forbidden roles | Role matrix 100 % |
| E2E | Playwright | Role journeys on seeded data, desktop + tablet viewport | All pass |
| Regression | Full suite in CI on every push; nightly E2E | | Green before merge |
| Accessibility | axe-core in Playwright, Lighthouse | Main screens S-02…S-15 | No serious/critical; Lighthouse a11y ≥ 95 |
| Performance | k6 or autocannon + seeded 1,500 patients | Freeze + calculate < 10 s; dashboards < 2 s p95 with 100 users | Thresholds met |
| Security | OWASP ZAP baseline, pnpm audit, gitleaks, role tests | | No high/critical open |

## Test data
- `prisma/seed.ts` (circular data) + `tests/fixtures/hospital.ts`: 4 wards, 80 beds, users for every role, 3 suppliers + phone supplier, price list, monthly limits.
- Ward 1 fixture = BR-5 worked example.
- Synthetic generator: N wards × M patients, random diets/home meals (seeded RNG), for performance and month-boundary tests (Thesis App. 9 approach).
- Names are fictitious. No real patient data in any environment except production.

## Core test cases

### Calculation (unit)
| ID | Case | Expected |
|---|---|---|
| TC-CAL-01 | BR-5 worked example, one-order mode | Exactly the table in BR-5 |
| TC-CAL-02 | Same ward, two-order mode, window A | Rice: V 150 g, V/2 75 g, V/N 150 g, ND 0 per patient |
| TC-CAL-03 | Window B (lunch) | V/N patients excluded; V/D included |
| TC-CAL-04 | V/ND patient | Only morning tea, morning meal, evening tea items |
| TC-CAL-05 | Milk on vegetable vs egg day | 28 g vs 25 g powder per full patient; "no milk" excluded |
| TC-CAL-06 | Curry stuff portions: full, half, paed 1–6 y, employee | 1, ½, ¼, ½ × Sch. 3 grams |
| TC-CAL-07 | Kitchen-confirmed donation 5 kg rice, cut 5 % | Net = (gross − 5 kg) × 0.95, then round up; recorded-but-unconfirmed donation not deducted |
| TC-CAL-08 | Coconut rounding | 2.5 → 3; no intermediate rounding |
| TC-CAL-09 | Paediatric measures by age 0.4 y / 0.8 y / 1.5 y / 4 y / 9 y | No diet / M4 / M3 / M2 / M1 (9 y → M1, or Half if MO chose) |
| TC-CAL-10 | HE diet with 2 items vs 1 item | Saves; 1 item rejected `HE_TWO_ITEMS` |
| TC-CAL-11 | TB long-term patient | +1 egg per day; tuna/herring blocked |
| TC-CAL-12 | Liquid diet day 4 | Reminder raised |
| TC-CAL-13 | Generic VEG resolved via vegetable plan 50/50 | Split equal; sum = scale |
| TC-CAL-14 | Decimal precision 1,500 patients | No float drift; matches high-precision reference |

### Day control
| TC-DAY-01 | Freeze at 12:00 creates snapshot ≤ 60 s; second run idempotent |
| TC-DAY-02 | Snapshot UPDATE/DELETE blocked by trigger |
| TC-DAY-03 | Worker down 11:50–12:20 → recovery snapshot equals as-at 12:00 state; flagged recovered |
| TC-DAY-04 | Tally mismatch blocks confirm with bed list |
| TC-DAY-05 | Diet changed after confirm → ward Open again |
| TC-DAY-06 | Discharge 11:59 excluded; 12:01 included |
| TC-DAY-07 | Admission 12:05 → flagged late, not in snapshot, appears in emergency top-up builder |
| TC-DAY-08 | Unconfirmed ward at cut-off → frozen + submit blocked until reviewed |

### Orders, approval, email
| TC-ORD-01 | Over-limit line without reason → submit 422 |
| TC-ORD-02 | Submitter approves → 403 SEPARATION_OF_DUTIES |
| TC-ORD-03 | Approve → one email per supplier, only own items, PDF + XLSX attached (Mailpit assertion) |
| TC-ORD-04 | No email before approval under any path (incl. job retries) |
| TC-ORD-05 | SMTP down → retries 1/5/15 min → FAILED + banner; resend works |
| TC-ORD-06 | Phone supplier → PHONED logged with ref |
| TC-ORD-07 | Return with reason → Draft, reason visible to clerk |
| TC-ORD-08 | Month boundary: limits reset on 1st (Asia/Colombo) |
| TC-ORD-09 | Price list change mid-month uses price valid on order date |

### Receiving and kitchen
| TC-REC-01 | Approver tries to receive → 403 |
| TC-REC-02 | Short line → ShortageEntry; later supply updates it |
| TC-REC-03 | Non-nominated or dearer substitute → 422 |
| TC-REC-04 | Received fields blank by default; save blocked while blank |
| TC-KIT-01 | Donation confirmed by kitchen deducted from next order only once |
| TC-KIT-03 | Clerk records donation; kitchen user can confirm, clerk cannot confirm own; Other item recorded, not deducted |
| TC-OTH-01 | For every list with Other (situation reason, shortage reason, meal difference reason, discharge outcome, extras, donation item, return/cancel category): empty specify → blocked UI + 422 OTHER_REQUIRED; filled → stored and shown |
| TC-KIT-02 | Distribution chart counts = snapshot counts per slot |

### Roles and security
| TC-SEC-01 | Full permission matrix: each role × each endpoint (allowed → 2xx, else 403) |
| TC-SEC-02 | NO cannot PUT diet; Admin cannot PUT diet |
| TC-SEC-03 | MO of Ward 1 cannot read Ward 2 patients |
| TC-SEC-04 | Lockout after 5 failures |
| TC-SEC-05 | Session expiry 8 h; idle lock 15 min |
| TC-SEC-06 | Patient names absent from logs and supplier emails |
| TC-SEC-07 | Scale edit endpoints absent; verification needs 2 different users |

### Reports and email
| TC-RPT-01 | Each report renders PDF, XLSX, CSV; totals equal on-screen totals |
| TC-RPT-02 | Health 730 A layout: Diets and Extras columns, morning items marked, signature line |
| TC-RPT-03 | Email report to group + extra address; logged; internal-domain allow-list enforced for patient reports |
| TC-RPT-04 | Scheduled daily summary sent at configured time |

### v1.1 additions
| ID | Case | Expected |
|---|---|---|
| TC-REM-01 | 2 patients without diet at 11:45 | One email per ward MO (Mailpit), banner, bed + BHT, no names |
| TC-REM-02 | Diet entered 11:59 | Included; log outcome DIET_ENTERED |
| TC-REM-03 | Still missing at 12:00 | Frozen "No diet — not ordered"; zero quantities for that patient |
| TC-REM-04 | MO without email | No email; clerk warning shown |
| TC-REM-05 | Lead time 30 min setting | Reminder at 11:30 next window |
| TC-WMC-01 | Expected lines equal distribution chart | Exact match |
| TC-WMC-02 | All received as ordered | All lines correct, time and user logged |
| TC-WMC-03 | Short + wrong kind | Difference entry; kitchen and clerk alerted |
| TC-WMC-04 | Received 31 min after meal time | Late flag |
| TC-WMC-05 | Edit after 24 h | 409; correction entry allowed |
| TC-CON-01 | Declare situation without active arrangement | 422 NO_ACTIVE_ARRANGEMENT |
| TC-CON-02 | Ward 1 fixture, dinner affected: 10 V, 3 V/2, 2 V/N, 1 ND | Dinner packets: Normal full 12, Half/child 3; ND 0 (V/N gets dinner) |
| TC-CON-03 | Same, lunch affected | Normal full 10, Half/child 3 (V/N excluded) |
| TC-CON-04 | Liquid-diet patient | Listed unmapped; submit blocked until decided |
| TC-CON-05 | Dinner affected only | Raw order has no dinner lines; morning lines still present |
| TC-CON-06 | Approve | Approvers emailed on submit; vendor email has packet table + extras, no names |
| TC-CON-07 | End situation early | Next window back to raw-provision order |
| TC-CON-08 | Packet receipt short 4 | Shortage Register entry; ward expected counts reflect packets |

### Email catalogue (v1.3)
| ID | Case | Expected |
|---|---|---|
| TC-EML-01 | Each email E-01…E-13 rendered with fixture data | HTML + text snapshots match 13A content; footer ref present |
| TC-EML-02 | Each email sent through Mailpit | Recipients, Cc, Reply-To, subject pattern and attachment names as 13A |
| TC-EML-03 | Privacy | No patient names in any subject; E-11/E-12 contain no names, beds or app links; E-03/E-13 with Health 31 to external domain refused |
| TC-EML-04 | Attachments > 10 MB | Internal: link instead; external: split per document |
| TC-EML-05 | Emailed PDF/XLSX equal downloaded file for same filters | Same SHA-256 |

### E2E journeys (Playwright)
J-1 MO sets diets for a ward incl. home meals and extras · J-2 NO admits, transfers, discharges · J-3 Clerk confirms wards → freeze (time travel) → submit · J-4 Approver approves → emails in Mailpit · J-5 Receiving with shortage → Health 945 · J-6 Clerk records donation → kitchen confirms → next order reduced · J-7 Admin first-run setup incl. SMTP test and two-person scale verification · J-8 Any role exports and emails a report · J-9 Reminder → MO enters diet → included (v1.1) · J-10 Nurse meal check with a difference (v1.1) · J-11 Clerk declares special situation → ready-made order → approve → vendor email → kitchen receipt → nurse check (v1.1).

## Defect tracking
Record in `KNOWN_ISSUES.md` (open) and `TEST_EXECUTION_REPORT.md` (per run). Fields: ID, title, severity (Critical/High/Medium/Low), steps, expected, actual, requirement ID, status, fix commit. Critical/High block release.
