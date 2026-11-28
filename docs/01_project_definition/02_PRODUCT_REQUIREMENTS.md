# 02 Product Requirements

Priority: **P1** = needed for first release · **P2** = needed before replacing paper · **P3** = later.

## Design principle: calculations without crowded screens
The circular is calculation-heavy. The user should never do or read the arithmetic.
1. **Capture once, as choices.** Diets are picked from large labelled tiles, never typed. Home meals are two switches. The circular code (V/2, V/N, ND) is generated and shown small, so paper users still recognise it.
2. **Show outcomes, hide working.** Screens show what to do and the result ("Order ready: 3 suppliers, 41 items"). The full calculation sits behind a "How was this worked out?" link for audit.
3. **Exceptions first.** Each home screen leads with what needs action (patients with no diet, wards not confirmed, items over limit). Everything normal stays quiet.
4. **One main number per screen.** Time to cut-off, patients without a diet, or amount over limit.
5. **Guided day.** One timeline shows the diet day (12 noon to 12 noon, Circ. para 2) and where each step sits.
6. **Paper names.** Labels match the forms staff know: Diet Sheet (Health 31), Extras Sheet (Health 32), Order for Raw Provisions (Health 730 A), Shortage Register (Health 945).

## Modules

### M1 Patients and beds — P1
- Admit: BHT number (unique), name, age, sex, ward, bed, nationality (for paying wards), food to avoid (free text).
- Transfer between wards; discharge with date and time; death with date and time (Circ. para 9.1.4).
- Ward bed board: every bed with patient and diet status.

### M2 Diets — P1
- Medical Officer sets diet type from the circular list only (Circ. para 4, 5).
- Portion: Full, Half (age 6–12 or medical opinion, Circ. para 5.2), Paediatric scale by age (Circ. para 5.3.2, auto-suggested from age).
- Home meals: "Lunch from home", "Dinner from home", "All food from home" → V/N, V/D, V/ND, ND (Circ. para 7.1–7.3).
- Extras: pick item and quantity; MO confirmation required (Circ. para 7.7).
- "Does not take milk" switch (Circ. para 17.3.6).
- Liquid diet auto-reminder after 3 days (Sch. 14).
- Diet stays until changed, discharge or (for liquid) reminder.
- Nurse cannot set a diet; nurse can send "Diet needed" flag to the MO (Thesis Table 4.5 #5).
- **Doctor reminder (v1.1):** 15 minutes before each order window closes, the ward's Medical Officers get an email and an in-app banner listing beds whose patients still have no diet. Diets still missing at cut-off are not ordered: the patient gets no hospital meal for that window (BR-11).

### M3 Today (diet day control) — P1
- Timeline of the diet day with cut-offs, delivery times and meal times.
- Ward readiness list: patients without diet, admitted after cut-off, not confirmed by clerk.
- Clerk confirms each ward's diet sheet (Circ. para 8.1.3).
- Automatic freeze at cut-off into a read-only snapshot (Circ. para 8.1.4).
- Tally check: diets + ND = patients present at tally time (Circ. para 8.1.4).
- Late admissions flagged for emergency top-up order.

### M4 Orders — P1
- Order calculated from the snapshot using scales (Sch. 2–15), spices (Sch. 3), milk (Circ. para 17), extras, home-meal removal, donations (Circ. para 19), wastage cut % (Circ. para 10.5). No kitchen leftovers deduction: exact quantities are ordered and fully cooked (v1.2, BR-8.2).
- Separate "Diets" and "Extras" columns (Circ. para 10.7); morning/afternoon items marked (Circ. para 10.6).
- Grouped by supplier and food group (Sch. 1 groups 01–06).
- Monthly limit check (digital CR book, Circ. para 10.10, Sch. 16). Over-limit lines need a reason and Procurement Board reference.
- Substitutes: only nominated substitutes from Sch. 1, price ≤ ordered item (Circ. para 12.14).
- Fish/dried fish from Ceylon Fisheries Corporation: logged phone/fax order type (Circ. para 3.ii, 10.4).
- Submit for approval → Approving Officer approves → system emails each supplier only its items, attaches PDF + Excel.
- Emergency top-up order: same flow, faster, marked "Emergency".
- Minor employees' order kept separate (Circ. para 10.2) — P2.

### M5 Receiving and shortages — P1
- Receiving Officer enters received quantity per line. The user who placed or approved the order cannot receive it (Circ. para 11.1).
- Short or rejected items go to the Shortage Register automatically (Circ. para 12.11). Late supplies recorded against the same entry.
- Quick checks shown as hints: egg ≥ 45 g, coconut avg 850 g, bread loaf ≥ 450 g (Circ. para 12.2, 12.5, Sch. 1).
- Substitute accepted: record item and price (Circ. para 12.14).

### M6 Kitchen — P1
- Distribution chart by ward, diet and meal, available before 2 p.m. (Circ. para 13.1).
- Employees' diet count day/night (Circ. para 13.1) — P2.
- Specimen table certification by Diet Stewardess and FMC member (Circ. para 14.1) — P2.
- No leftover recording: the hospital orders exact quantities and cooks everything, so nothing remains (v1.2; Thesis §4.4 confirms the hospital has no leftovers). Circ. para 16.1–16.2 kitchen book is therefore not implemented (A-19).
- **Donations (v1.2):** the Diet Clerk records each donation (donor, items, quantity, date, ward if the donor asks for a specific ward). The kitchen then confirms it physically received the items (quantity received, note). Only kitchen-confirmed quantities are deducted from the next order (Circ. para 19). Cooked food is not accepted. Letter of appreciation printable by the clerk.

### M7 Minor employees' diets — P2
- Applications (Sch. 18), active from approval date.
- Overseer marks daily per employee; leave and off days = no diet (Circ. para 6.7).
- Half diet scale (Sch. 15); weekly programme V×3, E, F, M/CF, DF (Circ. para 6.2).
- Recovery: Rs. 10.00 per month (Circ. para 6.3); no-show after order → cost recovered (Circ. para 6.6) — report only, no payroll link.

### M8 Milk — P1
- Milk quantity in every order: 224 ml (28 g powder) on vegetable days, 200 ml (25 g) other days (Circ. para 17.1).
- Milk Order (Health 202) and Milk Register (Health 893) reports (Circ. para 17.3.5).

### M9 Reports, export, email — P1
Every report: **View · Print · PDF · Excel · CSV · Email**.

| Report | Form | Priority |
|---|---|---|
| Diet Sheet per ward per day | Health 31 | P1 |
| Analysis of Diets (monthly) | Health 31 A | P1 |
| Extras Sheet | Health 32 | P1 |
| Summary of Extras | Health 32 A | P1 |
| Order for Raw Provisions | Health 730 A | P1 |
| Shortage Register | Health 945 | P1 |
| Milk Order / Milk Register | Health 202 / 893 | P1 |
| Kitchen distribution chart | — | P1 |
| Ward Meal Receipt Log (received vs expected per ward, meal, diet group; late and wrong-kind flags) | — | P1 |
| Special situation log and ready-made meal orders | — | P1 |
| Diet reminder log (who was emailed, when, which beds, resolved or not) | — | P1 |
| Monthly limit (CR book) | Sch. 16 | P1 |
| Ward diet summary (Circ. para 8.1.4 table) | — | P1 |
| Supplier monthly statement for voucher (ordered, received, shortages, deductions — Circ. para 18) | — | P2 |
| Minor employees' diet sheet and recovery list | Health 31 / Sch. 18 | P2 |
| Hospital Diet Card | Health 152 | P3 |
| Surprise Inspection Register | Health 894 | P3 |
| Paying ward cost vs limit (Circ. para 5.10) | — | P2 |

Email (every email, by receiving role, with content and attachments: `04_technical_architecture/13A_EMAIL_AND_NOTIFICATION_CATALOGUE.md`):
- Approved order → each supplier automatically (P1).
- "Email" button on any report: pick saved contacts or type an address, choose PDF/Excel, add a note (P1).
- Scheduled emails: daily summary to Director/FMC; monthly reports on day 1 (P2).
- Email log with status and one-click resend (P1).

### M10 Settings and master data — P1
- Users and roles; wards and beds; suppliers (food groups, email, phone, backup supplier).
- Price list per item per supplier per contract period (Circ. para 10.8).
- Monthly limits per item (Circ. para 10.10).
- Cut-off and delivery times; one or two orders per day; doctor reminder lead time (default 15 min).
- Contingency meal arrangements (standby vendor, packet types, prices, extras) — M14.
- Weekly diet programme (FMC, Circ. para 5.1.2–5.1.3).
- Wastage cut % per food group (Circ. para 10.5).
- Diet types and scales: **locked**. Viewable by all. Changeable only through a "new circular version" import by the Administrator with a second-person confirmation.
- First-run setup wizard and one-time scale verification sign-off.

### M11 Audit — P1
Every create, change, approve, freeze, send, receive and export recorded with user and time (Thesis NFR3).

### M12 Notifications — P1
- In-app banners: cut-off in 30 minutes with missing diets; order waiting for approval; email failed; delivery due; special situation active; ward meal difference reported.
- Emails (v1.1): diet reminder to MOs 15 minutes before cut-off (BR-11); special-situation order waiting → Approving Officers (BR-13).

### M13 Ward meal check — P1 (v1.1)
- When meals arrive on the ward, the Nursing Officer checks them against what the ward should receive (diet groups and portions, or packets in a special situation).
- One tap if everything is correct: "All received as ordered".
- Otherwise record the difference per line: number received, wrong kind (e.g. normal meal sent for a diabetic patient), note. Time received is logged automatically; late arrival flagged.
- Differences alert the kitchen and the Diet Clerk and appear in the Ward Meal Receipt Log report (BR-12).

### M14 Special situations: ready-made meals — P1 (v1.1)
For shutdowns, pandemics, curfews, travel restrictions, staff shortages or kitchen breakdown, when suppliers cannot deliver raw provisions or there are too few staff to cook.
- **Standby arrangement (Admin, set up in advance):** a contingency meal vendor with contract reference, validity dates, lead time, contact email/phone, packet types (each linked to the diet types it serves, with price per packet) and extra items it can supply (milk packets, bananas, bread, etc.). A backup vendor is optional. Circ. para 3.iv already allows cooked meals from contractors selected by procurement.
- **Declare a special situation (Diet Clerk):** reason, start and end date/time, which meals (morning, lunch, dinner, or all), which wards (all or selected). The declaration is logged and a banner is shown to all users while active.
- **Ready-made meal order:** the system turns the frozen diets into packet counts per meal, per packet type, per ward, plus extra items (milk for patients who take milk, extras ordered by MOs, items not inside packets). Patients whose diet has no matching packet type are listed so the clerk can arrange them separately.
- The raw-provision order for the affected meals is not created, so nothing is ordered twice.
- **Approval stays mandatory** (Circ. para 9.4); approvers are emailed immediately and the order is marked Urgent.
- After approval the vendor gets an email listing packets by meal, type and ward, extra items, delivery time and place, with PDF + Excel attached.
- **Kitchen receives the packets** (count per type; shortages to the Shortage Register), then distributes them to wards using the packet distribution chart.
- **Nurses confirm receipt** on the ward through the ward meal check (M13).
- The clerk ends the situation early or extends it; normal ordering resumes from the next window.

## "Other" options (v1.2, all screens)
Every choice list that offers **Other** shows a text field "Please specify" as soon as Other is chosen. The field is **mandatory**: the form cannot be saved or submitted while it is empty (minimum 3 characters). The text is stored, shown wherever the choice is shown, printed on reports and audited. Applies to: special-situation reason, shortage/rejection reason, ward meal difference reason, discharge outcome, extras (other item), donation item, order return reason category, cancelled order reason, transfer reason, and any future list with Other.

## Inputs and outputs
| Input | Who | Output |
|---|---|---|
| Admission / discharge | Nurse | Bed board, tally |
| Diet, extras, home meals | MO | Diet sheet, extras sheet |
| Ward confirmation | Clerk | Snapshot |
| Approval | Approving Officer | Supplier emails, signed 730 A |
| Received quantities | Receiving Officer | Shortage register, supplier statement |
| Donations | Clerk records → Kitchen confirms receipt | Next order deduction |

## Search and filtering
- Global search by BHT number or patient name (ward-scoped).
- Lists filter by ward, diet type, date, status. Defaults always "today" and "my ward".

## Import / export
- Import: food items, prices, limits, users from Excel template (P2). Scales only via controlled import.
- Export: PDF, Excel (.xlsx), CSV for all lists and reports.

## Out of scope
Clinical record (HIS) integration · SMS/WhatsApp · payroll deduction · supplier portal · nutrient analysis or AI diet planning · multi-hospital tenancy · native mobile apps · stock/inventory beyond receipts · billing paying patients.
