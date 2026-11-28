# 06 Software Requirements Specification

Status: v1.0 baseline written from `01_project_definition`. The agent maintains this file; every change goes in `CHANGELOG.md`.
IDs are permanent. Traceability: `REQUIREMENTS_TRACEABILITY_MATRIX.xlsx`.

## 1 Scope
Single-hospital web application implementing MOH General Circular 01-21/2015 for patient diets (P1) and minor employees' diets (P2): capture, calculation, ordering, approval, supplier email, receipt, kitchen, reports.

## 2 Functional requirements

### Patients (PAT)
| ID | Requirement | Acceptance criteria | Pri |
|---|---|---|---|
| PAT-01 | Admit patient with BHT no., name, age, sex, ward, bed, nationality, foods to avoid | BHT unique per hospital; bed must be free; saved patient appears on bed board within 2 s | P1 |
| PAT-02 | Transfer patient to another ward/bed | Diet carries over flagged "review after transfer" for receiving ward MO | P1 |
| PAT-03 | Discharge or record death with date and time | Excluded from windows whose cut-off is after discharge time; record read-only afterwards | P1 |
| PAT-04 | Search by BHT or name | Results limited to user's ward scope | P1 |
| PAT-05 | Nurse raises "Diet needed" | MO ward list shows flag at top | P1 |

### Diets (DIT)
| ID | Requirement | Acceptance criteria | Pri |
|---|---|---|---|
| DIT-01 | MO sets diet type from locked circular list | List = diet_types.csv; no free-text diet | P1 |
| DIT-02 | Portion Full/Half/Paediatric measure | Paediatric measure auto-suggested from age (BR-2.7); MO can override with Half for 6–12 | P1 |
| DIT-03 | Home-meal switches generate code | Codes per BR-2.4 table, incl. "/2" | P1 |
| DIT-04 | Extras with item and quantity | Saved to Extras Sheet; included in Extras column | P1 |
| DIT-05 | "Does not take milk" | Milk excluded for that patient | P1 |
| DIT-06 | Only MO role can save diets | API returns 403 for any other role; test exists | P1 |
| DIT-07 | Effective-dated history | Snapshot for any past cut-off reproducible from history | P1 |
| DIT-08 | Liquid diet reminder after 3 days | Banner on MO ward list | P1 |
| DIT-09 | Diet-specific rules (TB egg daily, diabetic weekly limits, HE ≥ 2 items) | Validation messages; HE cannot save with < 2 items | P1 |
| DIT-10 | Copy yesterday's diet / bulk "no change" on ward round | One tap confirms all unchanged beds | P1 |

### Diet day control (DAY)
| ID | Requirement | Acceptance criteria | Pri |
|---|---|---|---|
| DAY-01 | Timeline of diet day with windows, deliveries, meal times | Reflects settings; "now" marker | P1 |
| DAY-02 | Ward readiness: missing diets, late admissions, unconfirmed, changed since confirmed | Counts match data | P1 |
| DAY-03 | Clerk confirms ward | Blocked while tally mismatch (BR-4.3) | P1 |
| DAY-04 | Automatic freeze at cut-off | Starts ≤ 60 s after cut-off without user action; snapshot immutable (DB-level) | P1 |
| DAY-05 | Recovery freeze after downtime | Snapshot rebuilt from history as at cut-off; logged | P1 |
| DAY-06 | Order mode one/two windows | Setting change applies from next diet day | P1 |

### Orders (ORD)
| ID | Requirement | Acceptance criteria | Pri |
|---|---|---|---|
| ORD-01 | Calculate order from snapshot (BR-5) | Worked example in BR-5 reproduced exactly | P1 |
| ORD-02 | Deduct kitchen-confirmed donations and wastage % (no leftovers) | Each deduction visible in "How was this worked out?" | P1 |
| ORD-03 | Group by supplier and food group; Diets/Extras columns; morning items marked | Matches Health 730 A layout | P1 |
| ORD-04 | Monthly limit check | Amber ≥ 90 %, red > 100 %; red lines need reason + Procurement Board ref | P1 |
| ORD-05 | Submit → approve/return | Submitter ≠ approver; return requires reason | P1 |
| ORD-06 | Supplier email after approval only | Each supplier receives only its items; PDF + xlsx attached | P1 |
| ORD-07 | Phoned order type (Fisheries Corporation) | Logged with time, person, reference | P1 |
| ORD-08 | Emergency top-up order | Built from late admissions or manual lines; marked Emergency | P1 |
| ORD-09 | Price estimate total | Uses price list valid on order date | P1 |
| ORD-10 | Minor employees' separate order | Separate document number | P2 |

### Receiving (REC)
| ID | Requirement | Acceptance criteria | Pri |
|---|---|---|---|
| REC-01 | Enter received qty per line; default blank (not pre-filled with ordered) | Cannot complete with blanks | P1 |
| REC-02 | Separation of duties per order | Submitter/approver blocked with clear message | P1 |
| REC-03 | Shortage Register auto entries; late supply update | Health 945 report correct | P1 |
| REC-04 | Substitute recording with price check | Non-nominated substitute or higher price blocked | P1 |
| REC-05 | Quality hints | Shown per item type (BR-7.4) | P2 |

### Kitchen (KIT)
| ID | Requirement | Acceptance criteria | Pri |
|---|---|---|---|
| KIT-01 | Distribution chart ward × diet × meal | Available as soon as window frozen | P1 |
| KIT-02 | Donation recorded by Diet Clerk (donor, items incl. Other, qty, ward, Head approval for packed food) | Cooked food option absent | P1 |
| KIT-03 | Kitchen confirms donation receipt | Only confirmed qty deducted, once, from next order | P1 |
| KIT-04 | Specimen table certification | Stewardess + FMC member sign-off with time | P2 |

### Minor employees (EMP) — P2
EMP-01 applications (Sch. 18) · EMP-02 daily marking by overseer · EMP-03 half diet scale + weekly programme · EMP-04 recovery and no-show cost report.

### Reports, export, email (RPT)
| ID | Requirement | Acceptance criteria | Pri |
|---|---|---|---|
| RPT-01 | Reports listed in 02_PRODUCT_REQUIREMENTS M9 | Each has View, Print, PDF, Excel, CSV, Email | P1 |
| RPT-02 | Printed forms show form number, hospital name, date, page x of y, generated by/at | Layout check against circular | P1 |
| RPT-03 | Email any report to contacts or typed address with note | Delivered via SMTP; logged | P1 |
| RPT-04 | Scheduled emails | Daily/monthly schedules editable without code | P2 |
| RPT-05 | Email log with resend | Failed items visible to clerk/admin | P1 |

### Diet reminder (REM) — v1.1
| ID | Requirement | Acceptance criteria | Pri |
|---|---|---|---|
| REM-01 | Email + banner to ward MOs at cut-off − lead time for beds without diet | Sent within 60 s of reminder time; one email per MO per window; lists bed + BHT, no names | P1 |
| REM-02 | Lead time configurable (default 15 min) | Setting applies from next window | P1 |
| REM-03 | MO without email → in-app only + clerk warning | Warning visible on Today | P1 |
| REM-04 | Missing diets at cut-off frozen as "No diet — not ordered" | Not in order; shown on diet sheet and ward meal check | P1 |
| REM-05 | Reminder log with per-bed outcome | Report available | P1 |

### Ward meal check (WMC) — v1.1
| ID | Requirement | Acceptance criteria | Pri |
|---|---|---|---|
| WMC-01 | Expected list per ward × meal from snapshot (diet groups or packets) | Counts equal distribution chart | P1 |
| WMC-02 | "All received as ordered" one tap | Logs all lines as correct with time and user | P1 |
| WMC-03 | Record differences: count, wrong kind, note | Difference entry created; kitchen + clerk alerted | P1 |
| WMC-04 | Late flag | Received > meal time + 30 min (setting) flagged | P1 |
| WMC-05 | Ward Meal Receipt Log report | PDF/XLSX/CSV/email; filters ward, date, differences only | P1 |
| WMC-06 | Locked after 24 h; corrections as new entries | Edit API returns 409 after 24 h | P1 |

### Special situations and ready-made meals (CON) — v1.1
| ID | Requirement | Acceptance criteria | Pri |
|---|---|---|---|
| CON-01 | Admin maintains standby arrangements: vendor, contract ref, validity, lead time, packet types ↔ diet types, prices, extra items, backup vendor | Cannot save packet type without at least one diet type | P1 |
| CON-02 | Clerk declares special situation: reason, period, meals, wards | Audited; banner shown to all users while active | P1 |
| CON-03 | Ready-made order calculated from snapshot: packets per meal × type × ward + extras | Matches BR-13.4 test fixture | P1 |
| CON-04 | Unmapped diets listed "Arrange separately" with clerk choice | Order cannot be submitted until each is resolved | P1 |
| CON-05 | Raw-provision lines suppressed for affected meals | No duplicate ordering (test) | P1 |
| CON-06 | Approval required; approvers emailed; Urgent first in queue | Submitter ≠ approver | P1 |
| CON-07 | Vendor email after approval with packet table + extras, PDF + XLSX | No patient names | P1 |
| CON-08 | Kitchen receives packets; shortages to register; packet distribution chart | Counts flow to ward meal check | P1 |
| CON-09 | Extend / end situation | Normal ordering resumes from next window | P1 |
| CON-10 | Block when no active arrangement | Clear message to clerk and Admin | P1 |

### Other options (OTH) — v1.2
| ID | Requirement | Acceptance criteria | Pri |
|---|---|---|---|
| OTH-01 | Every list with "Other" shows mandatory "Please specify" | Save/submit blocked when empty, client and server (422 OTHER_REQUIRED) | P1 |
| OTH-02 | Specified text stored, displayed, printed, audited | Appears as "Other: <text>" in lists and reports | P1 |

### Email catalogue (EML) — v1.3
| ID | Requirement | Acceptance criteria | Pri |
|---|---|---|---|
| EML-01 | Emails E-01…E-13 implemented exactly as in 13A (trigger, recipients, subject, body, attachments) | Snapshot + Mailpit tests per email ID | P1 |
| EML-02 | Common layout, HTML + plain text, footer with reference | Every email passes layout test | P1 |
| EML-03 | Attachment naming, size limit 10 MB, PDF/Excel standards | Names match pattern; oversize → link | P1 |
| EML-04 | Privacy: no names in subjects; patient-level attachments internal-domain only; no app links in external emails | Automated checks | P1 |
| EML-05 | Diet office mailbox, phone and contact groups configurable in Setup | Used in Reply-To and footer | P1 |

### Settings (SET)
SET-01 users/roles/wards/beds · SET-02 suppliers + food groups · SET-03 price list by period · SET-04 monthly limits · SET-05 times and order mode · SET-06 weekly programme · SET-07 wastage % · SET-08 SMTP form with "Send test email" · SET-09 first-run wizard · SET-10 scale verification sign-off (two people) · SET-11 new circular version import (effective-dated). All P1 except SET-11 (P2).

### Audit and notifications (AUD, NOT)
AUD-01 log every create/change/approve/freeze/send/receive/export with user, time, before/after (P1); includes reminders, ward meal checks and special-situation actions (v1.1).
NOT-01 in-app banners: cut-off in 30 min with gaps; order awaiting approval; email failed; delivery due (P1).

## 3 Non-functional requirements
| ID | Requirement |
|---|---|
| NFR-01 Usability | Each role's daily task ≤ 3 screens; touch targets ≥ 44 px; plain English labels using circular form names; Sinhala and Tamil UI text (P2, i18n-ready from day one) |
| NFR-02 Performance | Dashboards < 2 s; full hospital order calculation < 10 s (Thesis NFR5) |
| NFR-03 Reliability | Cut-off job runs as a supervised separate worker; missed run detected and recovered (Thesis §5.5) |
| NFR-04 Security | See 15_SECURITY_AND_PRIVACY_SPECIFICATION |
| NFR-05 Integrity | Snapshots and approved orders immutable; changes create new versions |
| NFR-06 Compatibility | Latest Chrome, Edge, Firefox; tablets ≥ 768 px; phones usable for view |
| NFR-07 Maintainability | Times, suppliers, prices, limits changeable without code; config versioned |
| NFR-08 Accessibility | WCAG 2.2 AA |
| NFR-09 Portability | One Docker Compose deployment on a single server; no paid licences |
| NFR-10 Availability | Daily 06:00–20:00 critical window; backups daily, restore tested monthly |

## 4 Input/output specification
| Data | Format / rule |
|---|---|
| BHT number | Text, 1–20 chars, unique |
| Quantities | Decimal(12,3) in base unit (g, ml, each, portion, kg for fuel) |
| Money | Decimal(12,2) LKR |
| Dates | Stored UTC, shown Asia/Colombo, format DD/MM/YYYY, 12-hour time with a.m./p.m. |
| Exports | PDF (A4), XLSX, CSV UTF-8 |

## 5 Constraints and dependencies
Free/open-source stack (14_TECHNICAL_STANDARDS); SMTP server from hospital; seed data verified by hospital (BR-10).

## 6 Error handling
Plain-language messages saying what happened and how to fix it. Never show stack traces. Every server error logged with request ID shown to user for support.
