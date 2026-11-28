# 11 System Architecture

## 1 Shape
A **modular monolith**: one web app, one background worker, one database. Simple to run on one hospital server; no microservices.

```mermaid
flowchart LR
  subgraph Clients
    B1[Ward tablet]:::c
    B2[Office PC]:::c
    B3[Kitchen tablet]:::c
  end
  B1 & B2 & B3 -->|HTTPS| RP[Caddy reverse proxy<br/>auto TLS]
  RP --> APP[Next.js app<br/>UI + API route handlers]
  APP --> DB[(PostgreSQL 16)]
  WK[Worker process<br/>pg-boss jobs] --> DB
  WK -->|SMTP| MAIL[Hospital mail server]
  APP -->|enqueue jobs| DB
  BK[Backup job<br/>pg_dump nightly] --> DB
  BK --> ST[(Encrypted backup storage)]
  classDef c fill:#fff,stroke:#1F6B57
```

## 2 Layers (inside the app)
| Layer | Folder | Rule |
|---|---|---|
| UI | `src/app/(roles)/…`, `src/components` | No business logic; calls actions/API |
| API / actions | `src/app/api/v1/…`, `src/server/actions` | Auth, role + ward check, Zod validation, then call services |
| Services | `src/server/services` | Use cases (freeze, calculate order, approve, receive). Transactions here |
| Domain core | `src/domain` | **Pure TypeScript**, no I/O: diet codes, slot resolution, calculation engine, rounding, limit check, separation-of-duty rules. 100 % unit-tested |
| Data | `prisma/`, `src/server/repo` | Prisma client; repositories per aggregate |
| Jobs | `src/worker` | Cut-off freeze, watchdog, email send/retry, scheduled reports, liquid-diet reminders |
| Documents | `src/server/documents` | PDF (React-PDF), XLSX (ExcelJS), CSV builders — one builder per report, shared by download and email |

## 3 Modules
patients · diets · day-control (windows, confirmation, freeze) · orders · receiving · kitchen · employees (P2) · reports · email · settings · audit · auth.
Each module owns its services, repo and UI folder. Cross-module calls go through services only.

## 4 Key flows
**Freeze (cut-off):** worker job scheduled per window → service `freezeWindow(date, window)` in one transaction: read effective diets as at cut-off → write Snapshot + SnapshotLines → calculate draft Order + OrderLines with `calcTrace` → audit. Idempotent (unique on date+window). Watchdog runs at cut-off + 2 min; if no snapshot, runs recovery freeze using the same as-at query.

**Approve → send:** API `approveOrder` (checks role, approver ≠ submitter) → status Approved → enqueue one `send-order` job per supplier → worker renders PDF + XLSX → SMTP → OrderDispatch row updated; retries 1, 5, 15 min; then status Failed + banner.

**Report export / email:** same builder returns a Buffer; download streams it, email job attaches it.

## 5 Technology stack (free / open source)
| Concern | Choice | Reason |
|---|---|---|
| Language | TypeScript (strict) | One language front to back |
| Web framework | Next.js (App Router), React | Used in the thesis prototype; SSR + API in one app |
| UI | Tailwind CSS + shadcn/ui (Radix), Lucide icons | Accessible primitives, themeable to design system |
| Forms / validation | React Hook Form + Zod (shared schemas) | Same rules client and server |
| Database | PostgreSQL 16 | Transactions, JSONB for calc traces, reliable |
| ORM / migrations | Prisma | Typed queries, migration history |
| Auth | Auth.js (credentials provider), argon2id hashes | Username + password; no external IdP needed |
| Jobs / scheduling | pg-boss (Postgres-backed queue + cron) | No Redis; retries and schedules built in |
| Email | Nodemailer (SMTP) | Works with any hospital/government mail server |
| PDF | @react-pdf/renderer | Server-side, no headless browser |
| Excel / CSV | ExcelJS; native CSV writer | .xlsx with formatting; UTF-8 CSV |
| i18n | next-intl | English now, Sinhala/Tamil later without code changes |
| Dates | date-fns + date-fns-tz (Asia/Colombo) | Explicit time zone handling |
| Tests | Vitest (unit/integration), Playwright (E2E), Testcontainers or Compose DB | Real Postgres in tests |
| Packaging | Docker + Docker Compose; Caddy for HTTPS | One-command install |
| Dev mail | Mailpit | Captures email in development |

Use current stable versions at build time; pin exact versions in the lockfile; record choices in `DECISION_LOG.md`.

## 6 Third-party integrations
SMTP only. No cloud services required. Fonts self-hosted (no runtime call to Google Fonts in production).

## 7 Scalability
Target: one hospital, ≤ 1,500 beds, ≤ 200 concurrent users. Indexed queries, per-window snapshot tables, and calculation in memory (< 10 s for 1,500 patients) are sufficient. Horizontal scaling is not required; the worker must run as exactly one instance (pg-boss singleton for freeze jobs).

## 8 Non-goals
Microservices, message brokers, Kubernetes, multi-tenancy, offline-first sync.
