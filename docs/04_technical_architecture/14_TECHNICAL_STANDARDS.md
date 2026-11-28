# 14 Technical Standards

## Languages and tools
TypeScript `strict: true` everywhere. Node.js active LTS. pnpm. ESLint (typescript-eslint, react, jsx-a11y) + Prettier. Husky pre-commit: lint, typecheck, unit tests on changed files.

## Folder structure
```
/
├─ docs/                     ← this package (01–20 + agent records)
├─ prisma/ schema.prisma, migrations/, seed.ts
├─ reference/seed_data/      ← CSVs (read by seed)
├─ src/
│  ├─ app/                   ← Next.js routes
│  │  ├─ (auth)/login
│  │  ├─ (app)/today, ward/[id], orders/[id], approvals, deliveries, distribution, kitchen-book, reports, setup, settings
│  │  └─ api/v1/…
│  ├─ components/ ui/ (shadcn), shared/ (DayStrip, LeadPanel, BedCard, DietPanel, SupplierSection…)
│  ├─ domain/               ← pure logic, no imports from server/ or app/
│  │  ├─ diet-code.ts, slots.ts, calculate-order.ts, rounding.ts, limits.ts, separation.ts, tally.ts
│  │  └─ __tests__/
│  ├─ server/ services/, repo/, auth/, rbac.ts, audit.ts, documents/ (pdf, xlsx, csv per report), email/
│  ├─ worker/ index.ts, jobs/ (freeze, watchdog, send-order, scheduled-report, reminders)
│  ├─ i18n/ en.json, si.json, ta.json
│  └─ lib/ time.ts (Asia/Colombo helpers), money.ts, qty.ts
├─ tests/ e2e/ (Playwright), integration/
├─ docker/ Dockerfile, compose.yml, compose.dev.yml, Caddyfile
└─ scripts/ backup.sh, restore.sh
```

## Naming
- Files kebab-case; React components PascalCase; functions camelCase verbs (`freezeWindow`, `calculateOrder`).
- Domain terms match the circular: `dietSheet`, `extrasSheet`, `shortageRegister`, `crBook` (monthly limits), `bht`.
- Enums UPPER_SNAKE. DB per 12_DATABASE_DESIGN.

## Coding rules
- Domain functions are pure and deterministic: inputs in, result + trace out. Never read the clock inside domain code; pass `now`.
- Quantities: use a decimal library (decimal.js) in domain; never JS floats for money or quantities that are summed.
- Rounding only in `rounding.ts`, once, at order unit (BR-5.1).
- Every service method that changes data: one transaction, one audit entry.
- Authorisation in one place (`rbac.ts`): `assertCan(user, action, resource)`. No role checks scattered in UI.
- UI never decides permissions; it hides actions the API would reject but the API is the guard.
- No business logic in React components.
- Strings shown to users come from `i18n/*.json`.
- Time: store UTC; convert with `lib/time.ts`; tests run with `TZ=UTC` and assert Colombo output.

## Reuse
- One `ChoiceWithOther` component + one Zod helper `withOther(enum)` for every list that has Other (BR-14). No list may implement Other separately.
- One document builder per report; used by download, email and scheduled jobs.
- One `DataTable` component with built-in Export (PDF/Excel/CSV) and Email buttons.
- One `DietPanel` used by MO edit and NO view (read-only mode).

## Logging
- Structured JSON logs (pino): level, time, requestId, userId, route, durationMs. No patient names or passwords in logs; use IDs.
- Levels: error (needs action), warn (recovered problem, e.g. email retry), info (job runs, freezes), debug (dev only).
- Audit log is separate from technical logs and stored in the database.

## Error handling
- Throw typed `AppError(code, message, httpStatus, field?)`; handlers map to 13_API error format.
- User messages: what happened + how to fix. Examples: "Bed 12 is occupied by BHT 4410. Choose a free bed." / "Add a reason and Procurement Board reference for Coconuts before submitting."
- Unknown errors: log with requestId; show "Something went wrong. Reference: 7F3A. Try again; if it repeats, give this reference to the administrator."

## Code quality
- Coverage: domain ≥ 95 % lines and branches; services ≥ 80 %; overall ≥ 80 %.
- No `any` except at typed boundaries with a comment. No ts-ignore without issue reference.
- Lighthouse accessibility ≥ 95 on main screens; axe checks in Playwright.
- Functions ≤ 60 lines preferred; files ≤ 400 lines.

## Dependencies
- Only free, open-source, actively maintained packages with permissive licences (MIT, Apache-2.0, BSD, ISC). Record each new dependency and why in `DECISION_LOG.md`.
- Pin exact versions; lockfile committed; `pnpm audit` in CI — high/critical must be fixed or justified.
- Prefer platform features over new packages.
