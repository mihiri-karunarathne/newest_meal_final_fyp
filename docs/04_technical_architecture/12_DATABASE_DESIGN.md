# 12 Database Design

PostgreSQL 16 via Prisma. Naming: tables PascalCase singular (Prisma default), columns camelCase. IDs `cuid()` strings; human document numbers separate (e.g. `730A/2026/0331`). All timestamps `timestamptz` (UTC). Quantities `Decimal(12,3)`; money `Decimal(12,2)`.

## 1 Entity groups

```mermaid
erDiagram
  Ward ||--o{ Bed : has
  Ward ||--o{ Patient : current
  Patient ||--o{ PatientMovement : moves
  Patient ||--o{ DietEntry : "effective-dated"
  DietEntry ||--o{ DietExtra : has
  DietType ||--o{ DietEntry : typed
  ScaleVersion ||--o{ ScaleLine : contains
  DietType ||--o{ ScaleLine : for
  FoodGroup ||--o{ FoodItem : groups
  FoodItem ||--o{ FoodSubstitute : nominates
  Snapshot ||--o{ SnapshotLine : freezes
  Snapshot ||--o{ WardConfirmation : confirms
  Snapshot ||--o| Order : produces
  Order ||--o{ OrderLine : lists
  Order ||--o{ OrderDispatch : "sent to"
  Supplier ||--o{ OrderDispatch : receives
  Supplier }o--o{ FoodGroup : supplies
  Order ||--o{ Receipt : "received by"
  Receipt ||--o{ ReceiptLine : lines
  ReceiptLine ||--o| ShortageEntry : creates
  PriceList ||--o{ PriceListItem : prices
  User ||--o{ UserRole : holds
  User ||--o{ UserWard : scoped
```

## 2 Tables (key columns)

### Organisation and access
| Table | Columns | Constraints |
|---|---|---|
| Hospital | id, name, address, logoPath | single row |
| User | id, username, fullName, designation, email?, passwordHash, mustChangePassword, active, lastLoginAt | username unique |
| UserRole | userId, role (enum MO, NO, CLERK, APPROVER, RECEIVING, OVERSEER, ADMIN, MGMT) | PK (userId, role) |
| UserWard | userId, wardId | PK (userId, wardId) |
| Ward | id, code, name, category, active | code unique |
| Bed | id, wardId, label, active | unique (wardId, label) |

### Patients and diets
| Table | Columns | Constraints |
|---|---|---|
| Patient | id, bhtNo, fullName, age, sex, nationality (LOCAL/FOREIGN), foodsToAvoid, wardId, bedId, admittedAt, dischargedAt?, outcome (DISCHARGED/DIED/TRANSFERRED_OUT)? | bhtNo unique; one active patient per bed (partial unique index where dischargedAt is null) |
| PatientMovement | id, patientId, fromWardId, toWardId, fromBedId, toBedId, at, byUserId | |
| DietType | code (PK, e.g. NF), name, audience, schedules, locked=true | seeded, no update API |
| DietEntry | id, patientId, dietTypeCode, portion (FULL/HALF/PAED), paedMeasure?, lunchFromHome, dinnerFromHome, allFromHome, takesMilk, validFrom, validTo?, createdByUserId | at most one open entry per patient (validTo null); MO role enforced in service |
| DietExtra | id, patientId, foodItemId, qty, unit, validFrom, validTo?, authorisedByUserId | |
| DietNeededFlag | id, patientId, raisedByUserId, raisedAt, resolvedAt? | |

### Circular master data (locked)
| Table | Columns | Constraints |
|---|---|---|
| FoodGroup | no (01–06), name | |
| FoodItem | id, serial, groupNo, name, baseUnit (g/ml/each/pods/kg/portion), orderUnit, orderStep, active | serial unique |
| FoodSubstitute | foodItemId, substituteName, substituteFoodItemId?, rank | |
| ScaleVersion | id, label (e.g. "Circular 01-21/2015"), effectiveFrom, importedBy, confirmedBy | |
| ScaleLine | id, scaleVersionId, dietTypeCode, dayKey (V/E/F/MCF/DF/ALL or MON..SUN), measure? (1–4 paed), slot (MORNING_TEA/MORNING_MEAL/LUNCH/EVENING_TEA/DINNER/DAY_SPLIT), itemRef (foodItemId or generic key RICE/VEG/GREEN_VEG/PROTEIN/CURRY_PORTION), qty, unit, sourceRef ("Sch. 2"), verifyStatus | |
| SpiceLine | scaleVersionId, foodItemId, gramsPerPortion | |
| ScaleVerification | scaleVersionId, dietTypeCode, step (1/2), userId, at | step 2 user ≠ step 1 user |

### Programme and settings
| Table | Columns |
|---|---|
| WeeklyProgramme | id, audience (PATIENT/EMPLOYEE), weekday, variant, effectiveFrom, setByUserId |
| VegetablePlan | id, month, weekday or date, genericKey, foodItemId, share |
| Setting | key, value (JSONB), version, effectiveFrom, changedByUserId — current = latest effective; never overwritten |

### Day control
| Table | Columns | Constraints |
|---|---|---|
| Snapshot | id, dietDate, window (A/B/SINGLE), cutoffAt, frozenAt, recovered bool, scaleVersionId, settingsVersion | unique (dietDate, window); immutable (DB trigger blocks UPDATE/DELETE) |
| SnapshotLine | snapshotId, patientId, wardId, bedLabel, dietTypeCode, dietCode (e.g. V/2/N), portion, paedMeasure?, slots text[], takesMilk, extras JSONB | immutable |
| WardConfirmation | id, dietDate, window, wardId, status (CONFIRMED/REVIEWED_AFTER_FREEZE), confirmedByUserId, at, tallyPresent, tallyEntries | |

### Orders and supply
| Table | Columns | Constraints |
|---|---|---|
| Supplier | id, name, email?, phone, orderChannel (EMAIL/PHONE), backupSupplierId?, active | ≥ 1 food group |
| SupplierFoodGroup | supplierId, groupNo, itemOverrides? | |
| PriceList / PriceListItem | period from–to; supplierId, foodItemId, price per orderUnit | |
| MonthlyLimit | month (YYYY-MM), foodItemId, qty | unique (month, foodItemId) |
| Order | id, docNo, type (NORMAL/EMERGENCY/EMPLOYEE), snapshotId?, dietDate, window, status, submittedBy/at, approvedBy/at, returnReason?, cancelledReason? | docNo unique |
| OrderLine | id, orderId, foodItemId, supplierId, dietsQty, extrasQty, grossQty, donationQty, cutPct, netQty, orderQty, orderUnit, unitPrice, isMorningItem, limitPct, overLimitReason?, procurementBoardRef?, channel, calcTrace JSONB | |
| OrderDispatch | id, orderId, supplierId, channel, status (QUEUED/SENT/FAILED/PHONED), attempts, lastError?, sentAt?, phonedBy?, phoneRef? | |
| Receipt / ReceiptLine | receivedByUserId, at; orderLineId, receivedQty, status (FULL/SHORT/REJECTED/SUBSTITUTED), substituteFoodItemId?, substitutePrice?, note | receivedBy ∉ {submitter, approver} (service + check) |
| ShortageEntry | id, receiptLineId, shortQty, reason, laterSuppliedQty?, laterAt? | |
| Donation | id, date, donor, recordedByUserId, headApproved bool, wardId?, status (RECORDED/RECEIVED/PART_RECEIVED/APPLIED) | v1.2; no leftover table |
| DonationLine | id, donationId, foodItemId? , otherItemText?, qty, unit, receivedQty?, receivedByUserId?, receivedAt?, note?, appliedOrderId? | foodItemId or otherItemText required |

### Reminders, ward meal check, special situations (v1.1)
| Table | Columns | Constraints |
|---|---|---|
| DietReminder | id, dietDate, window, wardId, sentAt, recipientUserIds text[], emailStatus, beds JSONB [{patientId, bedLabel, bhtNo, outcome: DIET_ENTERED/NOT_ORDERED}] | unique (dietDate, window, wardId) |
| WardMealCheck | id, dietDate, window, wardId, mealSlot, mode (NORMAL/READY_MADE), checkedByUserId, receivedAt, allAsOrdered bool, late bool, supersedesId? | |
| WardMealCheckLine | id, checkId, lineKey (diet code group or packet type), expectedQty, receivedQty, wrongKind bool, note? | |
| StandbyArrangement | id, vendorSupplierId, contractRef, validFrom, validTo, leadTimeHours, deliveryPlace, backupArrangementId?, active | at least one packet type |
| PacketType | id, arrangementId, name (e.g. "Normal rice & curry — full"), mealSlots text[], portion (FULL/HALF_CHILD), price | |
| PacketTypeDiet | packetTypeId, dietTypeCode | PK (packetTypeId, dietTypeCode) |
| StandbyExtraItem | id, arrangementId, name, foodItemId?, unit, price, notInPackets bool | |
| SpecialSituation | id, reason (SHUTDOWN/PANDEMIC/TRAVEL/STAFF/KITCHEN/OTHER), reasonText?, startsAt, endsAt, mealSlots text[], wardIds text[] (empty = all), arrangementId, declaredByUserId, endedAt?, endedByUserId? | |
| ReadyMadeOrderLine | id, orderId, mealSlot, wardId, packetTypeId, qty, unitPrice | Order.type = URGENT_READY_MADE |
| ReadyMadeExtraLine | id, orderId, standbyExtraItemId, qty, unitPrice | |
| UnmappedPatient | id, orderId, snapshotLineId, decision (KITCHEN/EXTRA), decidedByUserId | all decided before submit |

User: `email` becomes required when the user holds role MO (validation).
Order.type enum adds `URGENT_READY_MADE`.

### Employees (P2)
Employee (id, name, designation, unit, salaryNo), EmployeeApplication (employeeId, approvedAt, activeFrom, activeTo), EmployeeDietMark (employeeId, date, shift DAY/NIGHT, mark DIET/ND, byUserId).

### Communication and control
| Table | Columns |
|---|---|
| Contact / ContactGroup | name, email; group membership (e.g. FMC members) |
| ReportSchedule | id, reportKey, frequency (DAILY/MONTHLY), time, dayOfMonth?, format, recipients, active |
| EmailLog | id, kind (ORDER/REPORT/ALERT), to, subject, attachments meta, status, attempts, error?, relatedId, retryOfId? |
| AuditLog | id, at, userId, action, entity, entityId, before JSONB, after JSONB, ip, requestId — append-only |

## 2a "Other" storage (v1.2)
Every enum column that has an OTHER value has a sibling `…OtherText` column (e.g. SpecialSituation.reasonText, ShortageEntry.reasonOtherText, WardMealCheckLine.reasonOtherText, Patient.outcomeOtherText, DietExtra.otherItemText). Check constraint: value = 'OTHER' ⇒ text not null and length ≥ 3.

## 3 Indexes
Patient(wardId, dischargedAt) · DietEntry(patientId, validFrom DESC) · SnapshotLine(snapshotId, wardId) · OrderLine(orderId, supplierId) · MonthlyLimit(month, foodItemId) · AuditLog(entity, entityId), AuditLog(at) · EmailLog(status, createdAt).

## 4 Integrity rules in the database
- Triggers: no UPDATE/DELETE on Snapshot, SnapshotLine, AuditLog; no UPDATE on Order after APPROVED except status/dispatch fields.
- Check constraints: quantities ≥ 0; validTo > validFrom.
- Effective-dated "as at" query function `diet_as_at(patientId, ts)` (SQL view or service) used by freeze and recovery.

## 5 Data retention
| Data | Keep |
|---|---|
| Orders, receipts, shortage register, snapshots, audit | 7 years [NEEDS INPUT: confirm Financial Regulations / audit retention period] |
| Patients and diets | 7 years after discharge, then anonymise name (keep BHT for audit link) [NEEDS INPUT] |
| Email log | 2 years |
| Sessions | 8 hours |

## 6 Migration strategy
Prisma Migrate; every change a reviewed migration; `prisma migrate deploy` on start-up of the app container (not the worker). Seed script loads `reference/seed_data/*.csv` idempotently (upsert by serial/code) and creates scale version 1 with status "Transcribed — verify". Destructive migrations require owner approval (20_MASTER §Approvals).
