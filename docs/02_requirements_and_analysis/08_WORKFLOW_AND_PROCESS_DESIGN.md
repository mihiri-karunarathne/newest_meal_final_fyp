# 08 Workflow and Process Design

## 1 The diet day (default two-order mode)

```mermaid
gantt
  title Diet day D (12 noon to 12 noon), Asia/Colombo
  dateFormat HH:mm
  axisFormat %H:%M
  section Wards
  MO ward round, diets entered       :07:00, 4h
  section Window A (evening + morning)
  Tally 11:00, clerk confirms        :11:00, 1h
  Freeze 12:00, order to approver    :milestone, 12:00, 0m
  Approve + email suppliers          :12:00, 1h
  Delivery 14:00, receive            :14:00, 30m
  Evening tea 14:30, dinner 17:30    :14:30, 3h
  section Window B (lunch D+1)
  Freeze 07:00 next day              :milestone, 23:59, 0m
```
Window B: freeze 07:00 (D+1) → approve → delivery 08:00 → lunch 11:30. One-order mode: single freeze 12:00, all slots.

## 2 Process flow (to-be)

```mermaid
flowchart TD
  A[Nurse admits patient<br/>BHT, bed] --> B{MO sets diet?}
  B -- not yet --> B1[Nurse raises 'Diet needed'] --> B
  B -- yes --> C[Diet active<br/>code auto-generated]
  C --> D[Clerk: Today screen]
  D --> E{Tally matches?}
  E -- no --> E1[Fix: missing diet / discharge / ND] --> E
  E -- yes --> F[Clerk confirms ward]
  F --> G((Cut-off: auto freeze))
  G --> H[Order calculated<br/>scales - home meals - donations - cut %]
  H --> I{Over monthly limit?}
  I -- yes --> I1[Reason + Procurement Board ref] --> J
  I -- no --> J[Clerk submits]
  J --> K{Approving Officer}
  K -- return --> H
  K -- approve --> L[Email each supplier<br/>PDF + Excel; phoned lines logged]
  L --> M[Receiving Officer enters received qty]
  M --> N{Short or rejected?}
  N -- yes --> N1[Shortage Register 945] --> O
  N -- no --> O[Kitchen: distribution chart, cook, serve]
  DN[Clerk records donation] --> DK[Kitchen confirms receipt] --> H2[Deducted next order]
```

## 2a Diet reminder (v1.1)
```mermaid
flowchart LR
  T[Cut-off − 15 min] --> C{Patients without diet?}
  C -- no --> X[Nothing sent]
  C -- yes --> E[Email + banner to ward MOs<br/>beds + BHT, link]
  E --> D{Diet entered before cut-off?}
  D -- yes --> O[Included in order]
  D -- no --> N[Frozen as 'No diet — not ordered'<br/>no hospital meal this window]
  N --> L[Logged; diet later applies to next window<br/>clerk may raise emergency top-up]
```

## 2b Ward meal check (v1.1)
```mermaid
flowchart LR
  K[Kitchen sends meals/packets] --> W[Nurse opens Meal check]
  W --> Q{As expected?}
  Q -- yes --> A[All received as ordered<br/>time logged]
  Q -- no --> F[Enter counts / wrong kind / note]
  F --> AL[Alert kitchen + clerk<br/>Ward Meal Receipt Log]
```

## 2c Special situation — ready-made meals (v1.1)
```mermaid
flowchart TD
  S[Clerk declares special situation<br/>reason, period, meals, wards] --> B[Banner for all users; audit]
  B --> F((Cut-off: freeze as usual))
  F --> R{Meal affected?}
  R -- no --> RAW[Raw-provision order as usual]
  R -- yes --> PK[Ready-made order: packets per meal × type × ward + extras]
  PK --> U{Unmapped diets?}
  U -- yes --> U1[Clerk: kitchen prepares or add as extra] --> SUB
  U -- no --> SUB[Submit — Urgent]
  SUB --> AP{Approving Officer<br/>emailed at once}
  AP -- approve --> V[Email standby vendor: packets + extras, PDF + Excel]
  V --> KR[Kitchen receives packets; shortages to register]
  KR --> DS[Packet distribution chart to wards]
  DS --> NC[Nurse meal check]
  AP -- return --> PK
  S -.end/extend.-> B
```

## 3 Navigation structure (per role, max 4 items)

| Role | Sidebar items |
|---|---|
| MO | My wards · Diet needed · Reports |
| NO | Ward beds · Meal check · Admit patient · Reports |
| Clerk | Today · Orders · Special situation · Donations · Reports |
| Approving Officer | Approvals · Reports |
| Kitchen / Receiving | Deliveries · Distribution · Donations · Reports |
| Overseer (P2) | Employees' diets · Reports |
| Admin | Setup · Users · Suppliers & standby meals · Reports |
| Management | Overview · Reports |

Landing page = first item. Everyone has the same Reports page, filtered by permission.

## 4 Decision points
| Point | Rule |
|---|---|
| Paediatric vs half | Age suggests; MO decides (BR-2.7) |
| Late admission | Next window or emergency top-up (BR-4.4) |
| Over limit | Reason + Procurement Board ref, else cannot submit (BR-6.2) |
| Approve / return | Approving Officer (BR-6.5) |
| Accept substitute | Nominated + price ≤ ordered (BR-7.3) |

## 5 Alternative flows
- **Emergency top-up:** Clerk → "New emergency order" → add late patients (auto-calculated) or items → submit → approve → send. Delivery time typed by clerk.
- **One-order mode:** Window B absent; Window A covers all slots.
- **Paper fallback (system down):** print last frozen diet sheets and last order from the daily 06:00 PDF pack emailed to the clerk (scheduled email), continue on paper, enter afterwards with "Late entry" flag.

## 6 Error and exception flows
| Event | Flow |
|---|---|
| Freeze job missed | Watchdog at cut-off + 2 min → run recovery freeze → notify Admin and Clerk |
| Email fails 3 times | Status "Failed — phone supplier"; banner to Clerk; print button |
| Approver absent | Any other active Approving Officer can approve; queue shows waiting time |
| Diet changed after freeze | Saved for next window; MO sees "applies from next window" |

## 7 State machines

```mermaid
stateDiagram-v2
  [*] --> Draft: freeze creates
  Draft --> Submitted: clerk submits
  Submitted --> Draft: approver returns (reason)
  Submitted --> Approved: approver approves
  Approved --> Sent: all suppliers emailed/phoned
  Approved --> PartlySent: some failed
  PartlySent --> Sent: retry/phone logged
  Sent --> Receiving: first delivery entered
  Receiving --> Closed: all lines received or in shortage register
  Draft --> Cancelled: clerk cancels (reason)
```

```mermaid
stateDiagram-v2
  [*] --> Open
  Open --> Confirmed: clerk confirms (tally ok)
  Confirmed --> Open: diet changed before cut-off
  Open --> FrozenUnconfirmed: cut-off
  Confirmed --> Frozen: cut-off
  FrozenUnconfirmed --> Frozen: clerk reviews
```
Ward diet sheet per window. Patient diet: `Needed → Active → Ended` (changed, discharged, died); every change is a new effective-dated row.
