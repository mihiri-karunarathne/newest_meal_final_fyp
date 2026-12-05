# DietDesk — Complete System Architecture, Frontend, Backend, Database & Workflow Guide

- **System Name:** DietDesk — Hospital Diet & Meal Management System
- **Regulatory Standard:** Sri Lanka Ministry of Health General Circular `01-21/2015` (*Supply of Diets to Patients and Minor Employees in Medical Institutions*)
- **Live Deployment:** `https://newest-meal-final-fyp.vercel.app`
- **Repository:** `https://github.com/mihiri-karunarathne/newest_meal_final_fyp`
- **Version:** `v1.1.0`

---

## 1. High-Level System Architecture

DietDesk is built as a **Layered Modular Monolith** — a single full-stack TypeScript codebase serving the responsive React UI, REST API (`/api/v1/*`), pure calculation domain core, server-side PDF/Excel/CSV builders, SMTP email dispatcher, and scheduled background jobs backed by PostgreSQL 16.

```mermaid
flowchart LR
  subgraph Clients["Hospital & Web Clients (No App Install)"]
    C1["Ward Tablet (MO / NO)"]
    C2["Office PC (Clerk / Approver / Admin)"]
    C3["Kitchen Tablet (Receiving / Kitchen)"]
  end

  subgraph WebApp["Next.js 15 App Router (TypeScript Strict)"]
    UI["Frontend UI Layer<br/>src/app/(app)/* + src/components/*"]
    API["REST API Route Handlers<br/>src/app/api/v1/*"]
    AUTH["Auth, RBAC & Ward Scope<br/>session.ts · rbac.ts · http.ts"]
    SVC["Application Services<br/>day-order · item-availability · reminders · reports"]
    DOM["Pure Domain Core (Zero I/O)<br/>src/domain/* (decimal.js)"]
    DOC["Document Builders<br/>React-PDF · ExcelJS · CSV"]
    MAIL["Email Engine<br/>Nodemailer (E-01 to E-13)"]
  end

  subgraph Scheduling["Scheduled Jobs"]
    CRON["Vercel Cron (/api/v1/cron)"]
    WK["pg-boss Worker (src/worker/index.ts)"]
  end

  subgraph DataInfra["Data & External"]
    DB[("PostgreSQL 16 (Neon / Docker)<br/>Prisma ORM + SQL Immutability Triggers")]
    SMTP["SMTP Server (Gmail / Hospital Mail / Mailpit)"]
  end

  C1 & C2 & C3 -->|HTTPS| UI
  UI -->|JSON / File Downloads| API
  API --> AUTH --> SVC
  SVC --> DOM
  SVC --> DOC
  SVC --> MAIL
  SVC --> DB
  CRON --> SVC
  WK --> DB
  WK --> SVC
  MAIL -->|TLS 587| SMTP
```

### 1.1 Architectural Layers & Separation Rules

| Layer | Location | Strict Responsibility |
|---|---|---|
| **Presentation (Frontend)** | `src/app/**`, `src/components/**` | Responsive React 19 UI, forms, tables, slide-over panels, modals. **Zero business math or permission enforcement** (hides disallowed controls for UX, while API enforces all guards). |
| **API / Transport** | `src/app/api/v1/**` | Every route handler follows the pipeline: `requireSessionUser()` → `assertCan(user, action, { wardId })` → `parseBody(zodSchema)` → Service / Prisma transaction → `writeAudit()` → JSON or binary stream. |
| **Application Services** | `src/server/services/**` | Multi-step transactional use cases: window freeze, raw & ready-made order calculation, approval & supplier email dispatch, MO reminder runs, budget availability checks, and report dataset assembly. |
| **Pure Domain Core** | `src/domain/**` | Pure, deterministic TypeScript using `decimal.js`. **Zero imports from `server/`, `app/`, Prisma, or the system clock.** Unit-tested independently (`vitest`). |
| **Data Access & Integrity** | `prisma/schema.prisma`, `prisma/triggers.sql`, `src/server/db.ts` | Prisma ORM models, partial unique indexes, `CHECK` constraints, and PostgreSQL triggers blocking `UPDATE`/`DELETE` on immutable audit/snapshot tables. |
| **Documents & Email** | `src/server/documents/builder.ts`, `src/server/email/mailer.ts` | Shared builders so downloaded and emailed PDF/XLSX/CSV files are byte-identical (verified with SHA-256 metadata in `EmailLog`). |
| **Background Scheduling** | `src/app/api/v1/cron/route.ts` (Vercel) & `src/worker/index.ts` (Docker `pg-boss`) | Runs MO 15-min pre-cut-off reminders, automatic cut-off window freeze, watchdog recovery, and standby contract expiry warnings. |

### 1.2 Technology Stack

| Concern | Technology | Why Selected |
|---|---|---|
| Language | TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`) | Shared types end-to-end across domain, API, and UI |
| Framework | Next.js 15 (App Router), React 19 | Unified SSR + REST Route Handlers + fast deployments |
| Styling & Typography | Tailwind CSS v3.4 + CSS design tokens + self-hosted `@fontsource/atkinson-hyperlegible` + `lucide-react` | WCAG 2.2 AA contrast, 44 px touch targets, zero runtime external font calls |
| Validation | Zod (`parseBody` + shared `withOther` helper) | Uniform validation and `422 OTHER_REQUIRED` / `422 ITEM_UNAVAILABLE` error responses |
| Exact Math | `decimal.js` | Prevents floating-point drift across 1,500+ patients and Rs. money calculations |
| Database & ORM | PostgreSQL 16 + Prisma 6 + `pg` | ACID transactions, JSONB calculation traces, DB-level triggers |
| Security & Auth | `@node-rs/argon2` (Argon2id 19 MiB), AES-256-GCM (`crypto.ts`), DB sessions (`UserSession`), Pino structured logs | Strong password hashing, encrypted SMTP password at rest, instant session revocation |
| Documents | `@react-pdf/renderer`, `exceljs`, UTF-8 BOM CSV writer | Pure server-side A4 PDFs and formatted Excel workbooks with no headless browser |
| Email | `nodemailer` + Gmail SMTP (live) / Mailpit (local dev) | Reliable SMTP delivery with HTML + plain-text alternatives |
| Testing | Vitest (`src/domain/__tests__/*` & `tests/integration/*`) | Deterministic unit tests + live PostgreSQL trigger/workflow integration tests |
| Hosting & Packaging | Vercel + Neon PostgreSQL (Cloud Auto-Deploy) & Docker Compose + Caddy (On-Prem Hospital Server) | Supports both instant cloud auto-deploy on `git push` and intranet Docker installs |

---

## 2. Frontend Architecture

### 2.1 Design System & Accessibility (`src/app/globals.css`, `src/app/layout.tsx`)
- **Colour Palette (Light & Dark Mode via CSS Variables & `[data-theme="dark"]`):**
  - **Ward Green (`--primary`):** `#1F6B57` (light) / `#5FBF9F` (dark) — primary actions, active nav, diet codes.
  - **Turmeric (`--turmeric`):** `#C98F0A` (light) / `#E8B84A` (dark) — cut-offs, focus ring (`3px`), near-limit / special-situation attention.
  - **Alert Red (`--alert`):** `#B3261E` (light) / `#F08A80` (dark) — missing diets, hard-blocked items, over-limit, shortages.
  - **OK Green (`--ok`):** `#2E7D4F` (light) / `#7FD39F` (dark) — confirmed wards, received in full, available items.
- **Typography:** Self-hosted `Atkinson Hyperlegible` (400 & 700), `17px` base size, `tabular-nums` on every count, weight, and rupee figure.
- **Touch & Tablet Ergonomics:** Minimum `44px` interactive height, responsive sidebar (230 px left sidebar on desktop → sticky horizontal scroll bar below `768px`), mobile chip timeline for `< 600px`, print stylesheet hiding chrome (`no-print`).

### 2.2 Shared Reusable UI Components (`src/components/`)

| Component | File | Role & Behaviour |
|---|---|---|
| **AppShell** | `src/components/AppShell.tsx` | Sticky top bar (hospital name, light/dark toggle, user name/designation, Sign out), non-dismissible **Special Situation Banner** (when active), role-filtered sidebar navigation, global `toast()` notification bar (`aria-live="polite"`), and `useApp()` context. |
| **DayStrip** | `src/components/DayStrip.tsx` | Signature 6 a.m.–6 p.m. horizontal timeline showing Lunch count (`07:00`), Lunch delivery (`08:00`), Tally (`11:00`), Order closes (`12:00`), Delivery (`14:00`), Dinner (`17:30`), turmeric cut-off rings, red `Now` marker, and responsive mobile chip mode. |
| **DietPanel** | `src/components/DietPanel.tsx` | 560 px right slide-over sheet shared by **MO** (full edit: 10 diet tiles, Full/Half/Paediatric M1–M4 segmented control with age suggestions, HE ≥ 2 protein picker, TB toggle, home-meal switches, Takes Milk switch, Extras with **hard-block alerts & clickable Schedule 1 substitutes**, live circular diet code preview in footer) and **NO** (read-only view + "Ask MO for a diet" + Discharge form with `ChoiceWithOther`). |
| **ChoiceWithOther** | `src/components/ChoiceWithOther.tsx` | Single reusable component enforcing `BR-14`: choosing `Other` immediately reveals a focused, required **"Please specify"** input (3–200 chars) with inline validation across every list in the app. |
| **CalcTraceModal** | `src/components/CalcTraceModal.tsx` | Modal opened by **"How was this worked out?"** on every order line: shows circular source schedule, per-diet-code patient counts & subtotals, extras, kitchen-confirmed donation deduction, wastage cut %, and final single round-up. |
| **EmailReportModal** | `src/components/EmailReportModal.tsx` | Shared dialog for `E-13` report sharing: contact group & individual contact chips, optional extra email address, attachment format (`PDF`, `Excel`, `Both`), and note. |

### 2.3 Complete Screen & Route Map (`src/app/`)

| Route | File | Roles | Purpose & Key Actions |
|---|---|---|---|
| `/` | `src/app/page.tsx` | All | Server-side redirect to each role's landing screen (`CLERK → /today`, `MO/NO → /ward`, `APPROVER → /approvals`, `RECEIVING → /deliveries`, `ADMIN → /setup`, `MGMT → /reports`). |
| `/login` | `src/app/login/page.tsx` | Public | Username + password login with Show Password toggle and one-click demo credential helper. |
| `/today` | `src/app/(app)/today/page.tsx` | Clerk | `DayStrip`, missing-diet Lead Panel + "See who" modal, **Email MO reminders**, per-ward Health 31 confirmation, **Freeze window & calculate order**. |
| `/ward` | `src/app/(app)/ward/page.tsx` | MO, NO | Ward selector, MO pre-cut-off warning banner, Bed Cards grid (red alert cards for missing diets), opens `DietPanel`, MO **"No change for remaining beds"**. |
| `/needed` | `src/app/(app)/needed/page.tsx` | MO | Aggregated list of patients without diets or flagged "Diet needed" by nurses across assigned wards. |
| `/admit` | `src/app/(app)/admit/page.tsx` | NO | Admit patient into a free bed (unique BHT, name, age, sex, nationality, ward, free bed dropdown, foods to avoid). |
| `/meal-check` | `src/app/(app)/meal-check/page.tsx` | NO | Check delivered meals per ward & slot (normal or ready-made packet mode): one-tap **"All received as ordered"** or log count/wrong-kind differences with `ChoiceWithOther` + automatic late detection (> 30 min). |
| `/orders` | `src/app/(app)/orders/page.tsx` | Clerk | Raw provisions order (Health 730 A) grouped by collapsible supplier sections, monthly quantity & Rs. budget status + **Schedule 1 substitute suggestions**, over-limit Procurement Board justification fields, `CalcTraceModal`, **Submit for approval**, PDF/Excel/CSV downloads. |
| `/limits` | `src/app/(app)/limits/page.tsx` | Clerk, Admin | **Budget & item limits**: set Monthly Rs., Yearly Rs., Block-under Rs. threshold (e.g. Rs. 500), and Monthly Qty per Schedule 1 item; shows live MTD/YTD spent, remaining Rs., `Available / Low / Blocked` status, and Schedule 1 substitutes. |
| `/kitchen-status` | `src/app/(app)/kitchen-status/page.tsx` | Clerk (read-only), Kitchen, Approver, Admin | Live read-only kitchen dashboard in 3 tabs: **1. Ingredients received & Health 945 shortages**, **2. Meal prep & ward distribution + kitchen-confirmed donations**, **3. Ward meal checks from nurses**. |
| `/approvals` | `src/app/(app)/approvals/page.tsx` | Approver | Approval queue sorting Urgent ready-made & emergency orders first, cost & over-limit review, **Approve and send to suppliers/vendor**, **Return to clerk** modal (`ChoiceWithOther`), Print for signature. |
| `/deliveries` | `src/app/(app)/deliveries/page.tsx` | Receiving | Blank-by-default received quantity inputs (`TC-REC-04`), quality check hints (egg ≥ 45 g, coconut ≥ 850 g, bread ≥ 450 g), live `Received in full` / `Short` badges, `ChoiceWithOther` shortage reason creating Health 945 Shortage Register entries, supports both raw orders and ready-made packets. |
| `/distribution` | `src/app/(app)/distribution/page.tsx` | Receiving, All | Ward × Meal cooked portions table + ready-made packets table, Print / PDF / Excel. |
| `/donations` | `src/app/(app)/donations/page.tsx` | Clerk, Receiving | Two-step Circular para 19 donations: Clerk records raw/packed donation (`ChoiceWithOther` item + Head approval tick, prints Letter of Appreciation PDF); Kitchen confirms actual received quantity so only confirmed amounts deduct from the next order. |
| `/situation` | `src/app/(app)/situation/page.tsx` | Clerk | Declare/end Special Situations (`SHUTDOWN`, `PANDEMIC`, `TRAVEL`, `STAFF`, `KITCHEN`, `OTHER`), auto-calculates ready-made meal packets + extras from standby contract, resolves unmapped patients (e.g. Liquid diet → Kitchen prepares vs Extra), submits Urgent order. |
| `/reports` | `src/app/(app)/reports/page.tsx` | All | Date & Ward filters, all 15 circular reports with **PDF / Excel / CSV / Email (`EmailReportModal`)**, scheduled emails list, and `EmailLog` audit table. |
| `/setup` | `src/app/(app)/setup/page.tsx` | Admin | 8-step setup checklist, SMTP Test Email (`E-07`), read-only circular **Diet scales** with two-person verification sign-off (`BR-10`), Staff list, and `AuditLog` viewer. |
| `/settings` | `src/app/(app)/settings/page.tsx` | Admin | Order mode (`TWO_ORDERS` vs `ONE_ORDER`), cut-off/delivery/reminder/late times, and FMC Weekly Diet Programme editor (Patients & Minor Employees). |
| `/standby` | `src/app/(app)/standby/page.tsx` | Admin | View active standby catering arrangement, contract validity, lead time, packet type → diet type mappings, prices, and extra items. |

---

## 3. Backend Architecture & REST API (`/api/v1/*`)

### 3.1 Request Lifecycle & Security Middleware
Every API route handler executes a strict server-side sequence:
1. **Authentication (`src/server/auth/session.ts`):** Reads HttpOnly `dietdesk_session` cookie, hashes token with SHA-256, looks up active `UserSession` (8-hour expiry), updates `lastActiveAt`, and loads `roles` & `wardIds`. Login enforces Argon2id verification + 5-failure / 15-minute account lockout.
2. **Authorisation & Ward Scoping (`src/server/rbac.ts`):** Calls `assertCan(user, action, { wardId })`. Ward-scoped roles (`MO`, `NO`) can ONLY read/write patients in their assigned `UserWard` rows; `ADMIN` has zero clinical diet write permissions; `NO` cannot write diets.
3. **Validation (`src/server/http.ts`):** `parseBody(zodSchema, json)` validates strict Zod schemas and converts `OTHER_REQUIRED` into HTTP `422`.
4. **Separation of Duties (`src/domain/separation.ts`):**
   - `approverUserId ≠ submitterUserId` (`BR-6.4`, HTTP `403 SEPARATION_OF_DUTIES`)
   - `receiverUserId ∉ { submitterUserId, approverUserId }` (`BR-7.1`, HTTP `403`)
   - `scaleVerifyStep2UserId ≠ step1UserId` (`BR-10.2`, HTTP `403`)
   - `donationKitchenReceiverId ≠ clerkRecorderId` (`BR-8.3`, HTTP `403`)
5. **Audit Trail (`src/server/audit.ts`):** Every mutation writes an append-only `AuditLog` record inside the same Prisma `$transaction`.
6. **Structured Error & Log Handling:** Returns `{ error: { code, message, field?, details?, requestId } }`. Technical logs (`pino` in `src/server/logger.ts`) redact `password`, `passwordHash`, `token`, `cookie`, `smtpPass`, `patientName`, and `fullName`.

### 3.2 Complete API Endpoints Catalogue

| Module | Endpoint | Methods | Roles | Key Responsibilities |
|---|---|---|---|---|
| **Health** | `/api/v1/health` | `GET` | Public | DB connectivity check, last snapshot freeze, worker heartbeat age, last SMTP success. |
| **Auth** | `/api/v1/auth/login` | `POST` | Public | Argon2id login, lockout check, creates `UserSession` + sets `HttpOnly; SameSite=Lax; Secure` cookie. |
| | `/api/v1/auth/logout` | `POST` | Any | Deletes `UserSession` in DB, clears cookie, audits `LOGOUT`. |
| | `/api/v1/auth/me` | `GET` | Any | Returns active `SessionUser`, `Hospital`, and active `SpecialSituation` banner data. |
| | `/api/v1/auth/change-password` | `POST` | Any | Validates password strength (≥ 10 chars, common-password blocklist), updates Argon2id hash. |
| **Patients** | `/api/v1/patients` | `GET`, `POST` | View: MO/NO/Clerk/Approver/Mgmt · Write: NO | Ward-scoped search & patient admission (checks unique BHT + unoccupied bed). |
| | `/api/v1/patients/[id]/discharge` | `POST` | NO | Discharges patient (`withOther` outcome), closes open `DietEntry` & `DietExtra` rows. |
| | `/api/v1/patients/[id]/transfer` | `POST` | NO | Moves patient to a free bed/ward (`PatientMovement` record + `withOther` reason). |
| | `/api/v1/patients/[id]/diet-needed` | `POST` | NO | Raises open `DietNeededFlag` for the ward's Medical Officers. |
| | `/api/v1/patients/[id]/diet` | `GET`, `PUT` | View: MO/NO/Clerk · Write: **MO only** | Effective-dated diet history & save; validates `HE ≥ 2` items; **hard-blocks `BLOCKED` budget extras (`422 ITEM_UNAVAILABLE`)**; resolves flags; reopens confirmed ward (`BR-4.1`). |
| **Wards** | `/api/v1/wards` | `GET` | Any | Lists active wards (ward-scoped for MO/NO) with bed occupancy status. |
| | `/api/v1/wards/[id]/board` | `GET`, `POST` | View: MO/NO/Clerk · POST: MO | Returns bed cards, computed circular diet codes, liquid-diet > 3-day flags, and enriched `extraFoodItems` with live Rs. budget availability & Schedule 1 substitutes. `POST` audits "No change for remaining beds". |
| | `/api/v1/wards/[id]/meal-check` | `GET`, `POST` | View: MO/NO/Clerk/Kitchen · Write: NO | Returns expected ward meal counts (cooked or ready-made packets); records `WardMealCheck` with auto late detection (`> 30 min`) and `withOther` difference reason. |
| **Day Control** | `/api/v1/day` | `GET`, `POST` | Clerk, Mgmt, Approver, Admin | `GET`: timeline, ward readiness, tally, reminders, snapshot. `POST`: `confirm_ward`, `send_reminders` (resends `E-01`), or `freeze` (idempotent snapshot + draft order calculation). |
| **Orders** | `/api/v1/orders` | `GET`, `POST` | View: Clerk/Approver/Receiving/Mgmt · POST: Clerk | Lists orders (urgent/emergency sorted first) + additive `itemAvailability` map (remaining Rs. & Sch. 1 substitutes). `POST` creates `EMERGENCY` top-up orders. |
| | `/api/v1/orders/[id]` | `GET`, `PATCH`, `POST` | Clerk, Approver | `PATCH`: saves over-limit Procurement Board justification or unmapped patient decision (`KITCHEN`/`EXTRA`). `POST`: `submit` (validates wards, limits, unmapped; sends `E-02` for urgent ready-made), `approve` (checks separation of duties; dispatches per-supplier `E-11` / vendor `E-12` PDF+XLSX), `return`, `cancel`, `phoned`. |
| | `/api/v1/orders/[id]/receipts` | `POST` | Receiving | Enforces separation of duties (`BR-7.1`), validates Schedule 1 nominated substitute price (`BR-7.3`), records `Receipt` + `ReceiptLine` + auto-creates `ShortageEntry` (Health 945) with `withOther`. |
| **Limits** | `/api/v1/limits` | `GET`, `PUT` | View: Clerk/Admin/Approver/Mgmt/MO · Write: Clerk, Admin | Reads & updates monthly/yearly Rs. & quantity allocations and `minRemainingRs` hard-block threshold per food item with live MTD/YTD spent and Schedule 1 substitutes. |
| **Kitchen & Donations** | `/api/v1/kitchen-status` | `GET` | Clerk (read-only), Receiving, Approver, Mgmt, Admin | Live read-only aggregation of approved order receipt status, Health 945 shortages, ward distribution portions, donations, and nurse meal checks. |
| | `/api/v1/distribution` | `GET` | All clinical/kitchen/clerk | Ward × Meal cooked portions and ready-made packet distribution counts. |
| | `/api/v1/donations` | `GET`, `POST` | View: Clerk/Receiving/Mgmt · POST: Clerk | Lists donation register; records raw/packed donations (`withOther` item, optional ward, Head approval). |
| | `/api/v1/donations/[id]/receive` | `POST` | Receiving | Kitchen confirms actual received quantity (checks separation vs recorder) so it deducts once on next order. |
| | `/api/v1/donations/[id]/letter` | `GET` | Clerk, Receiving | Generates printable PDF **Letter of Appreciation** (Circ. para 19). |
| **Special Situations** | `/api/v1/special-situations` | `GET`, `POST`, `PATCH` | View: All · Manage: Clerk | Declares special situation (requires active `StandbyArrangement`, `withOther`), auto-builds draft `URGENT_READY_MADE` order with packet & unmapped tables; extends or ends situation. |
| **Reports** | `/api/v1/reports` | `GET` | All | Returns 15-report catalogue, wards, schedules, contacts/groups, and recent `EmailLog`. |
| | `/api/v1/reports/[key]` | `GET`, `POST` | All | `GET`: streams `pdf`, `xlsx`, `csv`, or `json`. `POST`: emails report (`E-13`), enforcing `INTERNAL_EMAIL_DOMAINS` for patient-named reports (`Health 31`, `Health 32`). |
| **Admin** | `/api/v1/admin` | `GET`, `POST` | Admin (scales verify: Admin/Mgmt/Approver) | Setup state, users, suppliers, standby arrangements, locked circular scales, audit logs; actions: `save_settings`, `test_smtp` (`E-07`), `verify_scale` (2-person sign-off), `create_user`. |
| **Cron** | `/api/v1/cron` | `GET` | `CRON_SECRET` Bearer | Vercel Cron trigger for `?job=reminders` (`11:45 LKT`) and `?job=freeze` (`12:00 LKT`). |

### 3.3 Document Generation & Email Engine
- **Shared Document Builders (`src/server/documents/builder.ts`):**
  - **PDF (`buildReportPdf`):** A4 layout via `@react-pdf/renderer` with hospital header, circular form number, watermark support (`DRAFT — NOT APPROVED`), signature/electronic approval block, and `Page X of Y` footer.
  - **Excel (`buildReportXlsx`):** `ExcelJS` workbook with frozen header row, auto-filter, numeric types, optional secondary tabs (`ByWard`, `Extras`), and mandatory `"Info"` metadata tab.
  - **CSV (`buildReportCsv`):** UTF-8 with BOM (`\uFEFF`) for direct opening in Microsoft Excel.
- **15 Supported Reports (`src/server/services/reports.service.ts`):**
  `diet-sheet-h31`, `diet-analysis-h31a`, `extras-h32`, `extras-summary-h32a`, `order-h730a`, `shortage-h945`, `milk-h202`, `monthly-limits`, `distribution`, `supplier-statement`, `ward-meal-receipt-log`, `diet-reminders`, `special-situations`, `donation-register`, `ward-summary`.
- **Email Catalogue (`src/server/email/mailer.ts`):**
  - `E-01` Diet reminder to ward MOs (**beds & BHT numbers only — zero patient names**).
  - `E-02` Urgent ready-made order waiting for Approving Officers (draft watermarked PDF attached).
  - `E-06` Standby contract expiry alert to Admins.
  - `E-07` SMTP test email from Setup.
  - `E-11` Approved raw-provisions order to each supplier (ONLY that supplier's own lines, Health 730 A PDF + Excel attached, CC diet office).
  - `E-12` Approved ready-made meal order to standby catering vendor (packet totals, by-ward counts, extras, PDF + Excel attached, zero patient names).
  - `E-13` User-shared report email with internal-domain privacy enforcement.

---

## 4. Pure Domain Calculation Core (`src/domain/`)

All mathematical rules are pure TypeScript using `decimal.js` with zero I/O:

### 4.1 Raw Provisions Formula (`src/domain/calculate-order.ts`)
For each order window and food item $i$:
$$\text{DietNeed}(i) = \sum_{\text{patients}} \sum_{\text{slots} \in \text{window} \setminus \text{home} \setminus \text{readyMade}} \text{ScaleQty} \times \text{PortionFactor}$$
$$\text{Spices}(i) = \text{CurryPortions} \times \text{Schedule3Grams}(i)$$
$$\text{Milk} = \text{MilkTakingPatients} \times \text{PortionFactor} \times \begin{cases} 28\text{ g } (224\text{ ml}) & \text{Vegetable day} \\ 25\text{ g } (200\text{ ml}) & \text{Other days} \end{cases}$$
$$\text{Gross}(i) = \text{DietNeed}(i) + \text{Spices}(i) + \text{Milk}(i) + \text{Extras}(i)$$
$$\text{Net}(i) = \max\bigl(0,\ \text{Gross}(i) - \text{KitchenConfirmedDonations}(i)\bigr) \times \left(1 - \frac{\text{WastageCut\%}}{100}\right)$$
$$\text{OrderQty}(i) = \left\lceil \frac{\text{ConvertToOrderUnit}(\text{Net}(i))}{\text{OrderStep}(i)} \right\rceil \times \text{OrderStep}(i)$$

- **Single Rounding Rule (`src/domain/rounding.ts`):** All summation happens in base units (`g`, `ml`, `each`, `pods`); rounding UP occurs **once** at the final `OrderQty` step.
- **BR-5 Worked Example (Automated Acceptance Fixture in `domain.test.ts`):**
  Ward 1, Vegetable day, One-order mode (`10 × V`, `3 × V/2`, `2 × V/N`, `1 × ND`):
  - Rice: `3,175 g` → `3.18 kg`
  - Green vegetable: `1,500 g`
  - Vegetable (50/50 Pumpkin + Beans): `1,125 g + 1,125 g = 2,250 g`
  - Milk (veg day): `3,024 ml` (`378 g` powder)
  - Curry portions: `12.5` → Red onions `100 g`, Dry chillies `50 g`
  - Coconuts (`1/5` Day/Night): `2.5` → order `3` coconuts.

### 4.2 Item Rs. Budget Availability & Schedule 1 Substitutes (`src/domain/item-availability.ts`)
- Evaluates `mtdSpentRs`, `ytdSpentRs`, `monthlyBudgetRs`, `yearlyBudgetRs`, `minRemainingRs`, and quantity limits.
- **Hard-block condition:** `monthlyRemainingRs <= 0` OR `monthlyRemainingRs < minRemainingRs` (e.g. `< Rs. 500`) OR `yearlyRemainingRs <= 0` OR `yearlyRemainingRs < minRemainingRs` OR quantity limit `≥ 100%`.
- **Substitute selector (`selectSuggestedSubstitutes`):** Walks Schedule 1 `FoodSubstitute` entries in circular rank order, filters out any substitute that is itself `BLOCKED` or priced higher than the original item, and returns ready-to-select alternatives (e.g. **Apple → Guava, Pears**).

---

## 5. Database Design (PostgreSQL 16 + Prisma)

### 5.1 Entity-Relationship Overview

```mermaid
erDiagram
  Hospital ||--o{ Ward : operates
  Ward ||--o{ Bed : has
  Ward ||--o{ Patient : houses
  Bed ||--o{ Patient : occupies
  Patient ||--o{ PatientMovement : transfers
  Patient ||--o{ DietEntry : effective_dated
  Patient ||--o{ DietExtra : extras
  Patient ||--o{ DietNeededFlag : flagged
  DietType ||--o{ DietEntry : classifies
  User ||--o{ UserRole : holds
  User ||--o{ UserWard : scoped_to
  User ||--o{ UserSession : sessions
  FoodGroup ||--o{ FoodItem : groups
  FoodItem ||--o{ FoodSubstitute : nominates
  FoodItem ||--o{ MonthlyLimit : budgeted_by
  ScaleVersion ||--o{ ScaleLine : defines
  ScaleVersion ||--o{ SpiceLine : spices
  ScaleVersion ||--o{ ScaleVerification : verified_by
  Snapshot ||--o{ SnapshotLine : freezes
  Snapshot ||--o{ Order : generates
  Supplier ||--o{ OrderLine : supplies
  Order ||--o{ OrderLine : items
  Order ||--o{ OrderDispatch : emailed_or_phoned
  Order ||--o{ Receipt : received
  Receipt ||--o{ ReceiptLine : lines
  ReceiptLine ||--o| ShortageEntry : health_945
  Donation ||--o{ DonationLine : items
  StandbyArrangement ||--o{ PacketType : defines
  StandbyArrangement ||--o{ SpecialSituation : serves
  SpecialSituation ||--o{ Order : ready_made
  Ward ||--o{ WardMealCheck : checked
  WardMealCheck ||--o{ WardMealCheckLine : lines
  Ward ||--o{ DietReminder : reminded
```

### 5.2 Complete Table Groups (`prisma/schema.prisma`)

1. **Organisation & Access:** `Hospital`, `User` (Argon2id hash + lockout counters), `UserRole`, `UserWard`, `UserSession` (8h DB sessions), `Ward`, `Bed`.
2. **Patients & Effective-Dated Diets:** `Patient`, `PatientMovement`, `DietType` (12 locked circular codes: `NF`, `NH`, `PD`, `LT`, `HP`, `DB`, `KD`, `HE`, `LQ`, `PY`, `SP`, `EM`), `DietEntry` (`validFrom`/`validTo` history), `DietExtra`, `DietNeededFlag`.
3. **Circular Master Data (Locked):** `FoodGroup` (`01`–`08`), `FoodItem` (150+ Schedule 1 items + CFC fish + firewood, units, rounding steps, quality hints), `FoodSubstitute` (Schedule 1 nominated substitutes), `ScaleVersion`, `ScaleLine` (Schedules 2, 4, 15), `SpiceLine` (Schedule 3 — 14 spices), `ScaleVerification` (two-person sign-off).
4. **Programme, Settings & Budgets:** `WeeklyProgramme`, `VegetablePlan`, `Setting` (versioned JSONB), `SmtpConfig` (AES-256-GCM encrypted password), `MonthlyLimit` (`qty`, `budgetRs`, `yearlyQty`, `yearlyBudgetRs`, `minRemainingRs`).
5. **Day Control & Immutable Snapshots:** `Snapshot`, `SnapshotLine`, `WardConfirmation`.
6. **Orders, Supply, Receiving & Donations:** `Supplier`, `SupplierFoodGroup`, `PriceList`, `PriceListItem`, `Order`, `OrderLine` (with `calcTrace` JSONB), `OrderDispatch`, `Receipt`, `ReceiptLine`, `ShortageEntry` (Health 945), `Donation`, `DonationLine`.
7. **Reminders, Meal Check & Special Situations (v1.1):** `DietReminder`, `WardMealCheck`, `WardMealCheckLine`, `StandbyArrangement`, `PacketType`, `PacketTypeDiet`, `StandbyExtraItem`, `SpecialSituation`, `ReadyMadeOrderLine`, `ReadyMadeExtraLine`, `UnmappedPatient`.
8. **Minor Employees (P2) & Operations:** `Employee`, `EmployeeApplication`, `EmployeeDietMark`, `Contact`, `ContactGroup`, `ContactGroupMember`, `ReportSchedule`, `EmailLog`, `AuditLog`, `WorkerHeartbeat`.

### 5.3 Database-Level Integrity Triggers & Constraints (`prisma/triggers.sql`)
- **Partial Unique Indexes:**
  - `Patient_bedId_active_unique`: At most **one active (undischarged) patient per bed**.
  - `DietEntry_patientId_open_unique`: At most **one open (`validTo IS NULL`) diet per patient**.
- **Immutability Triggers (`prevent_immutable_mutation()`):**
  - Blocks all `UPDATE` and `DELETE` on `Snapshot`, `SnapshotLine`, and `AuditLog` at the PostgreSQL level (verified by integration tests).
- **`CHECK` Constraints (`BR-14`):**
  - Enforces non-null `>= 3`-character sibling text whenever `OTHER` is chosen on `Patient.outcome`, `ShortageEntry.reason`, `WardMealCheck.reason`, `SpecialSituation.reason`, `Order.returnCategory`, and `Order.cancelCategory`.

### 5.4 Seed Pipeline (`prisma/seed.ts` + `reference/seed_data/*.csv`)
Idempotently loads all 9 transcribed CSV files (`diet_types.csv`, `food_items_schedule1.csv`, `scale_normal_full_schedule2.csv`, `spices_schedule3.csv`, `portion_factors_schedule3.csv`, `scale_paediatric_schedule4.csv`, `scale_minor_employees_schedule15.csv`, `special_diet_rules.csv`, `settings_defaults.csv`) plus the Base Hospital sample fixture (4 wards / 80 beds, Ward 1 = exact BR-5 fixture, 8 staff accounts, 6 suppliers, 2026 price list, monthly/yearly budget limits including the Apple `< Rs. 500` demo cap, standby catering arrangement, and sample donations).

---

## 6. Complete End-to-End Workflows

### 6.1 Daily Normal Diet-to-Delivery Cycle

```mermaid
flowchart TD
  A["1. Nursing Officer (/admit)<br/>Admits patient into free bed (unique BHT)"] --> B{"MO sets diet?"}
  B -- "Not yet" --> B1["NO taps 'Ask MO for a diet'<br/>(DietNeededFlag)"] --> B
  B -- "15 min before cut-off" --> REM["Cron / Worker / Clerk sends E-01<br/>MO Reminder (beds + BHT, no names)"] --> B
  B -- "Yes" --> C["2. Medical Officer (/ward -> DietPanel)<br/>Picks Diet Tile, Portion, Home Meals, Milk, Extras<br/>(Blocked budget items rejected -> Sch. 1 substitutes offered)"]
  C --> D["3. Diet Clerk (/today)<br/>Checks tally & Confirms each ward (Health 31)"]
  D --> E(("Cut-off Freeze (12:00 / 07:00)<br/>Immutable Snapshot + Auto-Calculated Draft Order"))
  E --> F["4. Diet Clerk (/orders)<br/>Reviews Supplier sections, Calc Trace, Rs. & Qty Limits<br/>Enters Procurement Board ref if > 100% -> Submits"]
  F --> G{"5. Approving Officer (/approvals)<br/>Separation check: approver != submitter"}
  G -- "Return (reason)" --> F
  G -- "Approve" --> H["Auto-emails each supplier (E-11)<br/>ONLY its own lines + Health 730 A PDF & Excel"]
  H --> I["6. Kitchen / Receiving (/deliveries)<br/>Separation check: receiver != submitter & approver<br/>Enters blank received qty -> Shortages to Health 945"]
  I --> J["7. Kitchen (/distribution) & Clerk (/kitchen-status)<br/>Cooks & distributes ward meals<br/>Clerk monitors live receipt & prep status (read-only)"]
  J --> K["8. Nursing Officer (/meal-check)<br/>Confirms 'All received as ordered' or reports difference/late<br/>Visible immediately on Clerk's /kitchen-status & reports"]
```

### 6.2 Budget Cap Hard-Block & Schedule 1 Substitute Flow (`v1.1.0`)

```mermaid
sequenceDiagram
  actor Clerk as Diet Clerk (/limits)
  participant API as DietDesk API + DB
  actor MO as Medical Officer (/ward -> DietPanel)
  actor ClerkOrd as Diet Clerk (/orders)

  Clerk->>API: PUT /api/v1/limits (Apple: Monthly Rs. 450, Block under Rs. 500)
  API->>API: Save MonthlyLimit + AuditLog
  API-->>Clerk: Status = BLOCKED (Rem Rs. 450 < Rs. 500) · Sch. 1 subs: Guava, Pears

  MO->>API: GET /api/v1/wards/:id/board
  API-->>MO: Extra items + availability (Apple = BLOCKED, suggested: Guava, Pears)
  MO->>MO: Selects Apple -> Red Hard-Block Alert, 'Add extra' disabled
  Note over MO: No override allowed (zero funds). Taps 'Use Guava'
  MO->>API: PUT /api/v1/patients/:id/diet (with Guava substitute)
  Note over API: Server independently re-checks & rejects any BLOCKED item with 422 ITEM_UNAVAILABLE
  API-->>MO: Diet saved cleanly

  ClerkOrd->>API: GET /api/v1/orders
  API-->>ClerkOrd: Order lines + remaining Rs. budget + Suggested substitutes (Sch. 1)
```

### 6.3 Two-Step Donations Workflow (Circular para 19)
1. **Diet Clerk (`/donations`):** Records raw or packed food donation (cooked food disallowed), selects Schedule 1 item or `Other + specify`, ticks Head of Institution approval for packed food, prints **Letter of Appreciation (PDF)**. Status = `RECORDED`.
2. **Kitchen / Receiving (`/donations`):** Physically inspects and enters received quantity (separation enforced: cannot be same user as clerk recorder). Status = `RECEIVED` / `PART_RECEIVED`.
3. **Automatic Order Deduction:** Next `freezeWindow` calculation deducts **only kitchen-confirmed Schedule 1 quantities**, marks `DonationLine.appliedOrderId` so it is deducted **exactly once**, and never deducts non-Schedule-1 `Other` items.

### 6.4 Special Situation & Ready-Made Meals Workflow (`BR-13`)
1. **Administrator (`/standby`):** Configures active standby catering vendor contract, validity dates, lead time, packet type → diet type mappings, and extra items.
2. **Diet Clerk (`/situation`):** Declares special situation (`reason` with `ChoiceWithOther`, date range, affected meals, wards). Persistent non-dismissible turmeric banner activates hospital-wide for all roles.
3. **Auto Packet Order:** System calculates 1 packet per patient per affected meal (excluding ND & home meals; half/paediatric → half/child packet), excludes those slots from the raw provisions order (preventing double ordering), and lists unmapped diets (e.g. Liquid) for Clerk decision (`KITCHEN` vs `EXTRA`).
4. **Urgent Approval (`E-02`) → Vendor Dispatch (`E-12`):** Submitting immediately emails all active Approving Officers with a watermarked draft PDF; after approval, emails the standby vendor with packet totals, ward counts, and extras (PDF + Excel, zero patient names).
5. **Receiving & Ward Check:** Kitchen receives packets on `/deliveries` (shortages → Health 945), distributes via `/distribution`, and Nurses verify packets on `/meal-check`.

---

## 7. Deployment, CI/CD & Auto-Update Flow

### 7.1 Cloud Hosting (Vercel + Neon PostgreSQL — Active Production Setup)
```mermaid
flowchart LR
  DEV["Developer / Repo Update<br/>git push origin main"] --> GH["GitHub Repository<br/>mihiri-karunarathne/newest_meal_final_fyp"]
  GH -->|Webhook| V["Vercel Build<br/>node scripts/vercel-build.mjs"]
  V --> P1["1. npx prisma generate"]
  P1 --> P2["2. npx prisma db push (Neon)<br/>+ apply-triggers.ts"]
  P2 --> P3["3. Auto-seed if DB empty"]
  P3 --> P4["4. npx next build"]
  P4 --> LIVE["Live HTTPS Web App<br/>newest-meal-final-fyp.vercel.app"]
```
- **Zero-touch user updates:** Every push to `main` automatically rebuilds Next.js, syncs any additive Prisma schema updates to Neon PostgreSQL, and publishes the updated app to all users within ~60 seconds.
- **Scheduled Jobs:** `vercel.json` invokes `/api/v1/cron?job=reminders` (`11:45 a.m. LKT`) and `/api/v1/cron?job=freeze` (`12:00 noon LKT`) authenticated via `CRON_SECRET`.

### 7.2 On-Premise Hospital Server (Docker Compose)
- `docker/compose.yml` packages 4 services: `db` (`postgres:16-alpine`), `app` (Next.js standalone container), `worker` (`node dist/worker/index.js` running `pg-boss` with 30 s heartbeats), and `proxy` (Caddy reverse proxy with automatic TLS).
- Encrypted nightly database backup & restore provided in `scripts/backup.sh` and `scripts/restore.sh`.
- Local development uses `docker/compose.dev.yml` (PostgreSQL 16 on port `5439` + Mailpit on `1025`/`8025`).

### 7.3 Automated Quality Gates (`.github/workflows/ci.yml`)
Every push/PR verifies: `npm ci` → `prisma generate` → `npm run typecheck` → `npm run test:unit` (19 tests: BR-5 worked example, TC-CAL-01..14, 1,500-patient precision, ready-made packets, Rs. budget hard-block & Schedule 1 substitutes) → PostgreSQL integration tests (immutability triggers, idempotent freeze, E-01 reminders) → `npm run build` (all 39 routes + worker).
