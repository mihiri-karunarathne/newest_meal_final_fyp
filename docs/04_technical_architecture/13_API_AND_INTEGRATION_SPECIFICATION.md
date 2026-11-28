# 13 API and Integration Specification

REST-style JSON under `/api/v1`, implemented as Next.js route handlers. UI may call the same services through server actions; rules are identical. Every handler: authenticate → authorise (role + ward scope) → validate (Zod) → service → audit → response.

## Conventions
- Auth: session cookie (Auth.js), `HttpOnly`, `Secure`, `SameSite=Lax`. CSRF token on mutating requests from forms.
- Dates: ISO 8601 UTC in API; `dietDate` as `YYYY-MM-DD` (Asia/Colombo diet day start).
- Pagination: `?page=1&pageSize=50` → `{ items, page, pageSize, total }`.
- Errors: `{ error: { code, message, field?, requestId } }`. `message` is plain language shown to users.

| HTTP | code | When |
|---|---|---|
| 400 | VALIDATION | Input invalid (field set) |
| 401 | UNAUTHENTICATED | No session |
| 403 | FORBIDDEN | Role or ward scope; separation of duties (`SEPARATION_OF_DUTIES`) |
| 404 | NOT_FOUND | |
| 409 | CONFLICT | Frozen/approved record, duplicate BHT, occupied bed, stale version |
| 422 | RULE | Business rule (e.g. `TALLY_MISMATCH`, `OVER_LIMIT_REASON_REQUIRED`, `HE_TWO_ITEMS`, `OTHER_REQUIRED`) |
| 429 | RATE_LIMIT | Login attempts |
| 500 | INTERNAL | Unexpected; message includes requestId |

## Endpoints

### Auth
| Method | Path | Body / notes | Roles |
|---|---|---|---|
| POST | /auth/login | {username, password} | public |
| POST | /auth/logout | | any |
| POST | /auth/change-password | {current, new} | any |

### Patients
| GET | /patients?wardId&q&status | list, ward-scoped | MO, NO, CLERK, MGMT |
| POST | /patients | {bhtNo, fullName, age, sex, nationality, wardId, bedId, foodsToAvoid?} | NO |
| PATCH | /patients/{id} | details | NO |
| POST | /patients/{id}/transfer | {toWardId, toBedId, at} | NO |
| POST | /patients/{id}/discharge | {at, outcome} | NO |
| POST | /patients/{id}/diet-needed | | NO |

### Diets
| GET | /wards/{id}/board | beds + patient + current diet code | MO, NO (scoped), CLERK |
| PUT | /patients/{id}/diet | {dietTypeCode, portion, paedMeasure?, lunchFromHome, dinnerFromHome, allFromHome, takesMilk, extras:[{foodItemId, qty}]} → closes current entry, opens new | MO |
| POST | /wards/{id}/diets/no-change | confirms unchanged beds for today's round (audit only) | MO |
| GET | /patients/{id}/diet-history | | MO, NO, CLERK |

### Day control
| GET | /day?date | timeline, windows, per-ward readiness | CLERK, MGMT |
| POST | /day/{date}/{window}/wards/{wardId}/confirm | 422 TALLY_MISMATCH with bed list | CLERK |
| GET | /snapshots/{id} | | CLERK, APPROVER, RECEIVING, MGMT |
| POST | /day/{date}/{window}/freeze | manual only if job failed and watchdog did not run; ADMIN with reason | ADMIN |

### Orders
| GET | /orders?status&date | | CLERK, APPROVER, RECEIVING, MGMT |
| GET | /orders/{id} | lines grouped by supplier, flags | same |
| GET | /orders/{id}/lines/{lineId}/trace | calculation breakdown | same |
| PATCH | /orders/{id}/lines/{lineId} | {overLimitReason, procurementBoardRef} | CLERK |
| POST | /orders/{id}/submit | 422 if unconfirmed wards / missing reasons | CLERK |
| POST | /orders/{id}/approve | 403 SEPARATION_OF_DUTIES if submitter | APPROVER |
| POST | /orders/{id}/return | {reason} | APPROVER |
| POST | /orders/{id}/cancel | {reason} (Draft only) | CLERK |
| POST | /orders/emergency | {dietDate, patientIds?, lines?, deliveryAt} | CLERK |
| POST | /orders/{id}/dispatch/{supplierId}/resend | | CLERK, ADMIN |
| POST | /orders/{id}/dispatch/{supplierId}/phoned | {phoneRef, at} | CLERK |

### Receiving and kitchen
| POST | /orders/{id}/receipts | {lines:[{orderLineId, receivedQty, status, substituteFoodItemId?, substitutePrice?, note?}]} | RECEIVING |
| PATCH | /shortages/{id} | {laterSuppliedQty, laterAt} | RECEIVING |
| GET | /distribution?date&window | | KITCHEN, all view |
| POST | /donations | {date, donor, headApproved, wardId?, lines:[{foodItemId? , otherItemText?, qty, unit}]} | CLERK |
| GET | /donations?status | | CLERK, RECEIVING, MGMT |
| POST | /donations/{id}/receive | {lines:[{lineId, receivedQty, note?}]} | RECEIVING |
| GET | /donations/{id}/letter | PDF letter of appreciation | CLERK |

### Reminders, meal check, special situations (v1.1)
| Method | Path | Body / notes | Roles |
|---|---|---|---|
| GET | /reminders?date | reminder log with outcomes | CLERK, ADMIN, MO (own wards) |
| GET | /wards/{id}/meal-check?date&window&slot | expected lines | NO (scoped), CLERK, KITCHEN |
| POST | /wards/{id}/meal-check | {dietDate, window, slot, allAsOrdered} or {lines:[{lineKey, receivedQty, wrongKind, note}]} | NO |
| GET/POST/PATCH | /standby-arrangements | arrangement + packetTypes + extras | ADMIN (write), CLERK/APPROVER/KITCHEN (read) |
| GET | /special-situations?active=true | | all |
| POST | /special-situations | {reason, reasonText?, startsAt, endsAt, mealSlots, wardIds, arrangementId} → 422 NO_ACTIVE_ARRANGEMENT | CLERK |
| PATCH | /special-situations/{id} | {endsAt} extend / {end:true} | CLERK |
| GET | /orders/{id}/ready-made | packets per meal × type × ward, extras, unmapped patients | CLERK, APPROVER, KITCHEN |
| PATCH | /orders/{id}/unmapped/{lineId} | {decision: KITCHEN/EXTRA} | CLERK |
| POST | /orders/{id}/packet-receipts | {lines:[{packetTypeId, receivedQty, note}]} | RECEIVING |

Worker jobs added: `diet-reminder` (per window at cut-off − lead time), `notify-approvers-urgent`, `send-ready-made-order`.

### Reports and email
| GET | /reports | available reports for user | any |
| GET | /reports/{key}?date&month&wardId&format=pdf|xlsx|csv | streams file | per report |
| POST | /reports/{key}/email | {params, format, contactIds, groupIds, extraEmails, note} | any with view right |
| GET/POST/PATCH | /report-schedules | | CLERK, ADMIN |
| GET | /email-log?status | | CLERK, ADMIN |
| POST | /email-log/{id}/resend | | CLERK, ADMIN |

Report keys: `diet-sheet-h31`, `diet-analysis-h31a`, `extras-h32`, `extras-summary-h32a`, `order-h730a`, `shortage-h945`, `milk-h202`, `milk-register-h893`, `distribution`, `monthly-limits`, `ward-summary`, `supplier-statement`, `employee-diets` (P2), `paying-ward-cost` (P2), `ward-meal-receipt-log`, `special-situations`, `ready-made-order`, `diet-reminders` (v1.1), `donation-register` (v1.2).

### Settings and master data (ADMIN)
`/users`, `/wards`, `/beds`, `/suppliers`, `/price-lists`, `/monthly-limits`, `/settings`, `/weekly-programme`, `/vegetable-plan`, `/contacts`, `/smtp/test`, `/scales` (GET all roles), `/scales/{version}/verify` (POST, two different users), `/scales/import` (P2).

### Health
`GET /health` → {db, worker heartbeat age, lastFreeze, smtp last success}. Public, no data.

## Integration: SMTP
Full content of every email (recipients by role, subject, body, attachments): **13A_EMAIL_AND_NOTIFICATION_CATALOGUE.md**.
- Config: host, port, TLS mode, username, password (encrypted at rest), from address, reply-to. Set in Setup with "Send test email".
- Supplier email: subject `Order 730A/2026/0331 — Base Hospital — delivery 29/11/2026 2:00 p.m.`; body lists items in plain text; attachments PDF + XLSX.
- Failure handling: retry 1, 5, 15 min; then FAILED, banner to clerk, "Phone supplier" + print. Each attempt in EmailLog.
- Rate: max 30 emails/minute (configurable) to respect mail server limits.

## Rate limits
Login: 5 failed attempts per username per 15 min → 15-min lock + audit. API: 300 requests/min per user.
