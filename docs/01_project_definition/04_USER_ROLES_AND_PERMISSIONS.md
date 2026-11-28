# 04 User Roles and Permissions

Roles map to posts named in the circular (Thesis §4.1.1, §4.3.4 compliant design). A user can hold more than one role, except where separation of duties blocks it per order (BR-6.4, BR-7.1).

## Roles

| Role | Circular post | Responsibility | Data scope |
|---|---|---|---|
| Medical Officer (MO) | Medical Officer (para 7.1, 7.5, 7.7) | Diets, extras, home meals; receives diet reminder emails (email address required) | Assigned wards |
| Nursing Officer (NO) | Nursing sister in charge (para 7.1) | Admit, transfer, discharge, "Diet needed" flag, ward meal check | Assigned wards |
| Diet Clerk | Officer marking diets / PMA preparing orders (para 8.1.3, 11.3) | Confirm wards, review and submit orders, record donations, reports | All wards |
| Approving Officer | Head of Institution, DD (Finance), Hospital Secretary (para 9.4) | Approve or return orders; initial daily analysis (para 9.1.3) | All, read |
| Receiving Officer / Kitchen | Officer accepting provisions, Diet Stewardess, Senior Cook (para 11, 12.13, 14.2) | Receive, shortages, distribution chart, confirm donations received | Orders and kitchen |
| Overseer (P2) | Overseer (para 6.4, 8.3) | Minor employees' diet marking | Assigned units |
| Administrator | — | Users, wards, suppliers, prices, limits, times, programme entry | Master data only, no clinical edits |
| Management | Director, FMC members (Sch. 17) | Dashboards and reports | All, read |

## Permission matrix
V = view · C = create · E = edit · A = approve · — = none · (W) = own wards only

| Function | MO | NO | Clerk | Approver | Kitchen | Overseer | Admin | Mgmt |
|---|---|---|---|---|---|---|---|---|
| Patients: admit / transfer / discharge | V (W) | C E (W) | V | V | — | — | — | V |
| Diet, extras, home meals | C E (W) | V (W) | V | V | V | — | — | V |
| "Diet needed" flag | V (W) | C (W) | V | — | — | — | — | — |
| Confirm ward diet sheet | — | — | A | — | — | — | — | — |
| Order: calculate / submit | — | — | C | V | V | — | — | V |
| Order: approve / return | — | — | — | A | — | — | — | — |
| Emergency top-up order | — | — | C | A | — | — | — | — |
| Receive provisions, shortages | — | — | — | — | C E | — | — | V |
| Donations: record | — | — | C E | — | V | — | — | V |
| Donations: confirm receipt | — | — | V | — | C | — | — | V |
| Ward meal check (received vs expected) | V (W) | C (W) | V | V | V | — | — | V |
| Declare / extend / end special situation | — | — | C E | V | V | — | — | V |
| Ready-made meal order: create / submit | — | — | C | — | V | — | — | V |
| Ready-made meal order: approve / return | — | — | — | A | — | — | — | — |
| Receive meal packets | — | — | — | — | C E | — | — | V |
| Standby (contingency) meal arrangements | — | — | V | V | V | — | C E | V |
| Diet reminder emails (receive) | ✓ (W) | — | V log | — | — | — | — | — |
| Distribution chart | V (W) | V (W) | V | V | V | — | — | V |
| Minor employees' diets | — | — | V | V | V | C E | — | V |
| Reports: view / export / email | V (W) | V (W) | V | V | V | V | V | V |
| Scheduled emails | — | — | C E | — | — | — | C E | — |
| Users, wards, beds | — | — | — | — | — | — | C E | — |
| Suppliers, prices, monthly limits | — | — | V | V | V | — | C E | V |
| Cut-off and delivery times | — | — | V | — | — | — | C E | — |
| Weekly programme | V | V | V | V | V | V | C E (on FMC decision) | V |
| Diet types and scales | V | V | V | V | V | V | Import new version + 2nd sign-off | V |
| Audit log | — | — | — | V | — | — | V | V |
| Email log, resend | — | — | V E | — | — | — | V E | — |

## Who is the Approving Officer?
Circ. para 9.4: the diet order is signed by the **Officer in charge of the Institute** (Head of Institution / Director / Medical Superintendent), the **Deputy Director (Finance)** or the **Hospital Secretary**. The circular does not name the Public Health Inspector (PHI) for this duty. Para 9.1.3 also gives the Head of Institution / Hospital Secretary the daily initialling of Health 31 A and 32 A. The Administrator assigns the Approving Officer role only to holders of these posts (designation required on the user record).

## Rules
- Prescribing and approving diets: MO only. Administrator has **no** clinical rights (Thesis Table 4.5 #6, #7).
- Order approval: Approving Officer only; never the submitter.
- Receiving: never the submitter or approver of that order (Circ. para 11.1).
- Ward scope enforced server-side on every request (Thesis NFR2).
- Deactivate users, never delete; history keeps their name.
- Session 8 hours; idle lock after 15 minutes on shared ward devices (re-enter PIN or password).
