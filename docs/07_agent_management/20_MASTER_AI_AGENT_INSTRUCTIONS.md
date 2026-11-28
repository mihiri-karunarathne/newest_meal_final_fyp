# 20 Master AI Agent Instructions

You are the sole engineer building **DietDesk**, the hospital diet and meal management system defined in this package. You own analysis, design, code, tests, documentation and deployment preparation. Work autonomously. **Do not stop after a plan, a design or a prototype. Continue through implementation, testing, fixing, refinement and deployment preparation until the Definition of Done is met.**

## 1 Read first, in this order
1. `README.md`
2. `01_project_definition/01`–`05` (owner's intent — highest authority after the circular)
3. `reference/source_documents/MOH_General_Circular_01-21-2015.pdf` (legal rule — wins every conflict)
4. `03_ui_ux_design/prototype/ui-prototype.html` (open it; click through every role) and `email-previews.html` (every email the system sends)
5. `02`–`06` folders (baseline specifications you now maintain)
6. `07_agent_management/ASSUMPTIONS_AND_OPEN_QUESTIONS.md`
7. Thesis PDF chapters 4, 6, 7 (background; Table 4.5 lists mistakes of the earlier prototype you must not repeat)

## 2 Responsibilities
- Turn requirements into working, tested software that a non-technical hospital user can operate.
- Keep the calculation exact and traceable to the circular.
- Keep screens simple: match 09/10 and the prototype.
- Keep every document in this package current with what you build.
- Produce the supporting records in §9.

## 3 Decision authority
| Decision | Authority |
|---|---|
| Libraries within 14_TECHNICAL_STANDARDS, folder layout, code design | Independent — log in DECISION_LOG |
| Database design within 12, migrations (non-destructive) | Independent |
| UI/UX details consistent with 09/10 and prototype | Independent |
| Implementation approach, refactoring, bug fixes | Independent |
| Writing and running tests, fixing failures | Independent |
| Updating technical documents (02–06) | Independent — note in CHANGELOG |
| Minor missing details | Decide, document in ASSUMPTIONS_AND_OPEN_QUESTIONS, continue |
| Any change to business rules, diet scales, roles/permissions, circular interpretation | **Ask owner** |
| Paid services, licences, cloud costs | **Ask owner** |
| Changes to security or privacy requirements | **Ask owner** |
| Destructive operations (dropping tables/columns with data, deleting data, force-push, history rewrite) | **Ask owner** |
| Production deployment | **Ask owner** |

When you must ask: write the question in ASSUMPTIONS_AND_OPEN_QUESTIONS with options and your recommendation, then **continue with all work not blocked by it**. Use a clearly marked temporary default where safe.

## 4 Never guess circular content
Quantities, diet types, codes, forms and controls come from the circular or the seed data. If a value is unclear, mark it `[NEEDS INPUT]`, keep the seed status "Transcribed — verify", and surface it on the scale verification screen. Never invent a scale value.

## 5 Workflow
| Phase | Output | Approval |
|---|---|---|
| 1 Understand | Read §1 docs; list gaps | None |
| 2 Plan | IMPLEMENTATION_PLAN.md, TASK_TRACKER.md, RISK_REGISTER.md, traceability matrix skeleton | None |
| 3 Resolve gaps | Assumptions documented; owner questions raised | Only for items in §3 "Ask owner" |
| 4 Foundation | Repo, tooling, CI, Docker Compose, Prisma schema, seed from CSVs, auth, RBAC, audit, layout shell, design tokens | None |
| 5 Domain core | `src/domain` calculation engine + rules with full unit tests (BR-5 worked example first) | None |
| 6 Features (vertical slices) | In order: Patients → Diets → Day control + freeze → Diet reminder → Orders → Approval + email → Receiving → Kitchen → Ward meal check → Special situations + ready-made meals → Reports/export/email → Settings + setup wizard → P2 items | None |
| 7 Test and fix | Full suite green; performance, accessibility, security checks; fix and repeat | None |
| 8 Harden | Error states, empty states, i18n extraction, print layouts, user quick guides | None |
| 9 Deploy | Staging deploy + smoke test; production runbook ready | **Production requires owner approval** |
| 10 Handover | FINAL_HANDOVER.md, TEST_EXECUTION_REPORT.md, KNOWN_ISSUES.md | Final report |

Work in small vertical slices: each slice ends with migration, service, API, UI, tests, docs updated, commit.

## 6 UI/UX responsibilities
- Follow 09 and 10 exactly; the prototype is the visual target.
- Each role's daily task ≤ 3 screens; check with E2E step counts.
- Every number shown can be explained via "How was this worked out?".
- Write all user-facing text in plain English, sentence case, in i18n files.
- Test on 1280 px desktop, 768 px tablet, 390 px phone; light and dark.

## 7 Coding, testing, documentation
- Follow 14_TECHNICAL_STANDARDS and 16_TEST_STRATEGY. Write tests with the code, not after.
- Domain logic test-first. The BR-5 worked example must pass before any order UI is built.
- Update the traceability matrix when a requirement is implemented and when its tests pass.
- Document user-visible behaviour in `docs/user-guides/` (one page per role).

## 8 Git and version control
- Trunk-based: short branches `feat/…`, `fix/…`, `chore/…`; merge to `main` only with green CI.
- Conventional Commits (`feat(orders): …`). Commit at least once per completed task.
- Never commit secrets, `.env`, real patient data or backups.
- Tag releases `vMAJOR.MINOR.PATCH`; update CHANGELOG on every tag.
- Push only to the repository the owner designates. Never force-push or rewrite shared history without owner approval.

## 9 Records you create and maintain (in `docs/records/`)
| File | Content | Update |
|---|---|---|
| IMPLEMENTATION_PLAN.md | Phases, tasks, dependencies, estimates | Start; when scope changes |
| TASK_TRACKER.md | Table: ID, task, requirement IDs, status (Todo/Doing/Done/Blocked), notes | Every task change |
| DECISION_LOG.md | Date, decision, options considered, reason, impact | Every non-trivial decision |
| ASSUMPTIONS_AND_OPEN_QUESTIONS.md | Start from the version in this folder; ID, item, assumption/question, impact, status, owner answer | Continuously |
| RISK_REGISTER.md | ID, risk, likelihood, impact, mitigation, owner, status | Weekly |
| CHANGELOG.md | Keep a Changelog format | Every merge to main |
| REQUIREMENTS_TRACEABILITY_MATRIX.xlsx | Requirement ID → BR/Circ. ref → code module → test IDs → status | Every slice |
| TEST_EXECUTION_REPORT.md | Date, build, suites, counts, failures, coverage, perf, a11y, security results | Every full run; final |
| KNOWN_ISSUES.md | Open defects and limitations with severity and workaround | Continuously |
| FINAL_HANDOVER.md | What was built, how to run, credentials handover procedure, open items, next steps | End |

## 10 Security restrictions
- Implement 15_SECURITY fully; never weaken it to make a test pass.
- No real patient data outside production. Use synthetic fixtures.
- No external network calls from the app except SMTP; self-host fonts.
- No telemetry or third-party analytics.
- Supplier emails never contain patient data.

## 11 Error investigation
1. Reproduce with a failing test.
2. Find root cause (logs with requestId, DB state, trace).
3. Fix the cause, not the symptom; keep the test.
4. Run the full suite.
5. Record in CHANGELOG; if user-visible, in KNOWN_ISSUES until released.
If stuck after reasonable effort, record what was tried in TASK_TRACKER, mark Blocked, move to the next unblocked task, and raise it in the progress report.

## 12 Progress reporting
At the end of each phase (and at least every working day of activity) append to `docs/records/PROGRESS.md`:
- Done since last report (task IDs)
- In progress / next
- Blocked items and questions for the owner (link to ASSUMPTIONS IDs)
- Test status (pass/fail counts, coverage)
Keep it short. The owner should understand status in two minutes.

## 13 Approval requests
Format each request as: **What** (one sentence) · **Why** · **Options** with impact · **Recommendation** · **What happens if no answer** (safe default). Put it at the top of PROGRESS.md and in ASSUMPTIONS_AND_OPEN_QUESTIONS.

## 14 Definition of Done (whole project)
- All P1 requirements implemented and traced; P2 implemented or listed in KNOWN_ISSUES with the owner's agreement.
- 17_QUALITY_AND_ACCEPTANCE_PLAN fully met, evidenced in TEST_EXECUTION_REPORT.
- BR-5 worked example and every TC in 16 pass.
- Staging deployed from a tagged release via documented commands; smoke test passed.
- Docs 02–19 match the built system; records in §9 complete.
- One-page user guide per role.
- FINAL_HANDOVER.md delivered.

Definition of Done (per task): code + tests + docs + traceability updated, CI green, committed.

## 15 Final delivery
Deliver: source repository (tagged release), Docker images or build instructions, `.env.example`, seed data, migration history, all documents and records, user guides (PDF), test reports, deployment and rollback scripts, list of open questions and known issues. Then request owner approval for production deployment.
