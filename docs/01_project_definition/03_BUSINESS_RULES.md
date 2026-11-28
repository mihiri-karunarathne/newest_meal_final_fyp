# 03 Business Rules

All quantities come from the circular. Where the circular is silent or unclear, the rule is marked **ASSUMPTION** (listed again in `ASSUMPTIONS_AND_OPEN_QUESTIONS.md`) or **[NEEDS INPUT]**.
Time zone: Asia/Colombo.

## BR-1 Diet day and order windows
- BR-1.1 A diet day runs 12.00 noon to 12.00 noon next day (Circ. para 2).
- BR-1.2 Meal slots and times (Circ. para 14.3): Evening tea 2.30 p.m., Dinner 5.30 p.m., Morning tea 6.30 a.m., Lunch 11.30 a.m. Sch. 2 also lists a morning rice portion (75 g) → slot **Morning meal** served with morning tea. ASSUMPTION A-02.
- BR-1.3 Order mode is a setting:
  - **Two orders (default, Thesis §4.5.1):** Window A closes 12.00 noon on day D → evening tea, dinner (D), morning tea and morning meal (D+1); delivery 2.00 p.m. Window B closes 07.00 on D+1 → lunch (D+1); delivery 8.00 a.m.
  - **One order:** closes 12.00 noon on day D, covers all slots of the diet day.
  - Delivery times follow Circ. para 11.8 (8.00 a.m., 2.00 p.m.); configurable.
- BR-1.4 Tally time 11.00 a.m. (Circ. para 8.1.4); Window B tally = its cut-off time.

## BR-2 Diet entry
- BR-2.1 Only a Medical Officer sets or changes a diet, extras or home-meal marks (Circ. para 7.5, 7.7). Login identity replaces the signature.
- BR-2.2 Diet types are fixed to the circular list (Circ. para 4):

| Code | Diet type | Scale | Notes |
|---|---|---|---|
| NF | Normal full | Sch. 2, 3 | Variant V/E/F/MCF/DF from weekly programme |
| NH | Normal half | ½ of Sch. 2, 3 | Age 6–12, or medical opinion (Circ. para 5.2) |
| PD | Paediatric | Sch. 4 measures 1–4 | Age bands: 6–12 y, 2–6 y, 1–2 y, 6 m–1 y (Circ. para 5.3.2). Under 6 months: no diet |
| LT | Long-term (TB, leprosy, cancer, mental, burns, rehabilitation) | Sch. 5, 6, 7 | TB: 1 egg daily, no tuna or herring (Circ. para 5.4.2). Separate order book option (Circ. para 5.4.1) |
| HP | High protein | Sch. 8, 9 | See BR-2.8 |
| DB | Diabetic | Sch. 10, 11 | Rules in BR-2.9 |
| KD | Kidney | Sch. 12 | Weekly programme |
| HE | High protein / high energy | Sch. 13 | Normal diet + ≥ 2 items from: 1 egg, 200 ml milk (25 g powder), 60 g chicken, 60 g fish. Vegan: 60 g dhal, 60 g kawpi/green gram/gram, 60 g soya |
| LQ | Liquid (clear) | Sch. 14 | Remind MO after 3 days |
| PY | Paying patient | MO picks scale | Cost per day ≤ Rs. 500 (Sri Lankan) / Rs. 1000 (foreigner) (Circ. para 5.10.1) |
| SP | Special (medical advice) | Itemised by MO | Circ. para 5.11 |
| EM | Minor employee half diet | Sch. 15 | Employees only |

- BR-2.3 **[NEEDS INPUT]** Circ. para 4 maps "High protein" to Sch. 8, 9 and "High protein/high energy" to Sch. 13, but the schedule titles are the reverse (Sch. 8/9 "High Protein/High Energetic", Sch. 13 "High Protein"). The para 22 schedule list is also numbered differently. Confirm mapping with the hospital.
- BR-2.4 Home meals (Circ. para 7.1–7.3). Two switches produce the code:

| Lunch from home | Dinner from home | All food from home | Code (vegetable day example) | Slots supplied |
|---|---|---|---|---|
| off | off | off | V | all |
| on | off | — | V/N | all except lunch |
| off | on | — | V/D | all except dinner |
| on | on | — | V/ND | morning tea, morning meal, evening tea |
| — | — | on | ND | none |

  The letter before "/" follows the day's variant (V, E, F, M/CF, DF). Half diets add "/2" (Circ. para 7.6), e.g. E/2.
- BR-2.5 Extras: item + quantity, recorded on the Extras Sheet (Health 32), ordered in the order's Extras column (Circ. para 7.7, 8.2, 10.7).
- BR-2.6 "Does not take milk" removes milk for that patient (Circ. para 17.3.6).
- BR-2.7 Age guides portion: under 12 → paediatric suggested (Circ. para 5.3.1); MO may choose Normal half for 6–12. Under 6 months → no diet; formula via extras.
- BR-2.8 High protein: add at least two Sch. 13 items to the normal diet; pregnant mothers: one item (Sch. 13 item 5).
- BR-2.9 Diabetic (Sch. 11 §4): eggs ≤ 2/week, chicken ≤ 2/week, other meat ≤ 1/week, dry fish ≤ 1/week, banana replaces milk, 1 coconut per 10 patients.
- BR-2.10 A diet stays active until changed, discharge, death or transfer review. Every change is kept with start time (effective-dated), so any past snapshot can be rebuilt.
- BR-2.11 A Nursing Officer cannot set a diet. They can raise "Diet needed" on a patient; the MO sees it at the top of the ward list.

## BR-3 Weekly programme
- BR-3.1 Normal diets per week (Circ. para 5.1.2): Vegetable 1 day (Sunday by default); Egg/Fish/Meat or canned fish/Dried fish 4 days; 2 days chosen by lowest market price.
- BR-3.2 FMC sets the programme (Circ. para 5.1.3). System warns if vegetable days ≠ 1; for the 2 flexible days it shows the cheapest option from the price list as a suggestion.
- BR-3.3 Minor employees (Circ. para 6.2): V 3 days, E 1, F 1, M/CF 1, DF 1.
- BR-3.4 Programme published to: wards, ward clerical branch, order officer, supplier, payment branch, diet stewardess (Circ. para 5.1.3) → PDF + email.
- BR-3.5 Generic scale lines resolve to Sch. 1 items: "Rice" → red raw rice by default (Circ. para 5.1.1); "Vegetable" and "Green vegetable" → the items chosen for that day in the monthly vegetable programme (Circ. para 5.1.4), quantity split equally across chosen items unless the programme gives shares; protein lines follow the day's variant (E → 3001 eggs, MCF → chicken or canned fish as programmed, F/DF → Ceylon Fisheries Corporation).

## BR-4 Ward confirmation, freeze and tally
- BR-4.1 Diet Clerk confirms each ward's diet sheet before the order is submitted (Circ. para 8.1.3). Changes after confirmation show "changed since confirmed" and need one more tap.
- BR-4.2 At cut-off the system freezes all active diets into a read-only snapshot automatically (no button). Unconfirmed wards are frozen too and flagged; the order cannot be submitted until the clerk reviews them.
- BR-4.3 Tally check (Circ. para 8.1.4): per ward, diets + ND entries must equal patients present at tally time. Mismatches listed by bed; confirmation blocked until resolved.
- BR-4.4 Patients without a diet at cut-off are listed; they are not ordered and receive no hospital meal for that window (BR-11.4). Patients admitted after cut-off are flagged "late" for an emergency top-up or the next window.
- BR-4.5 Discharged at or before 12.00 noon → "ND discharged", excluded (Circ. para 8.1.3).

## BR-5 Ingredient calculation
For each order window and each food item *i*:

```
Diet need(i)  = Σ patients Σ scale lines(diet type, day variant/weekday, slot in window, slot not from home)
                  quantity × portion factor
Spices(i)     = curry portions × Sch. 3 grams          (portion factors: full 1, half ½, paediatric 1–6 y ¼, employee ½)
Milk          = milk-taking patients × portion factor × (224 ml / 28 g powder on vegetable days, else 200 ml / 25 g)
Extras(i)     = Σ authorised extras
Gross(i)      = Diet need + Spices + Milk + Extras
Net(i)        = Gross − donations confirmed by kitchen (Circ. para 19)
After cut(i)  = Net × (1 − wastage cut % of the food group)   (Circ. para 10.5, default 0 %)
Order qty(i)  = After cut rounded UP to the supplier's order unit (whole eggs, whole coconuts, 0.1 kg, ...)
```

- BR-5.1 Calculate in grams/millilitres/counts. Round only once, at Order qty. Display kg/l with 2 decimals.
- BR-5.2 Portion factors: Full 1; Half ½ (Circ. para 5.2.1); Paediatric uses its own Sch. 4 measure (not a factor); Minor employee uses Sch. 15.
- BR-5.3 Slot attribution of Sch. 2 lines follows the schedule's own column headings: "Day" → lunch, "Night" → dinner, "Mor/Eve" → morning and evening tea, "Day/Night" → split half lunch, half dinner (ASSUMPTION A-01). Rice uses the schedule note: morning 75 g, day 100 g, night 75 g. Protein items (egg, fish, meat, dry fish) → lunch (Circ. para 14.3: protein with lunch, dinner vegetables only).
- BR-5.4 Milk: Circ. para 17.1 (224/200 ml) overrides Sch. 2 (200 ml). **[NEEDS INPUT]** Circ. para 17.2 states 1 kg powder → 8,520 ml, which conflicts with 28 g → 224 ml (8,000 ml/kg). System uses 25/28 g per patient; confirm.
- BR-5.5 Bread 125 g may replace rice on medical recommendation (Sch. 2 note) → extra/substitution chosen by MO.
- BR-5.6 Morning/afternoon items (tea, sugar, plantains, bread) separated on the order (Circ. para 10.6).
- BR-5.7 Fish and dried fish → Ceylon Fisheries Corporation by phone/fax if requested (Circ. para 3.ii, 10.4): order line type "Phoned", logged with time and person.

### Worked example (acceptance test fixture)
Ward 1, vegetable day, one-order mode. 10 × V (full), 3 × V/2 (half), 2 × V/N (full, lunch from home), 1 × ND. No donations or cut.

| Item | Calculation | Result |
|---|---|---|
| Rice | 10×250 + 3×125 + 2×(75+75) + 0 | 3,175 g = 3.18 kg |
| Green vegetable | 10×120 + 3×60 + 2×60 | 1,500 g |
| Vegetable | 10×180 + 3×90 + 2×90 | 2,250 g |
| Milk (veg day) | (10 + 1.5 + 2) × 224 ml | 3,024 ml (378 g powder) |
| Curry portions | 10 + 1.5 + 2×0.5 | 12.5 portions |
| Red onions | 12.5 × 8 g | 100 g |
| Dry chillies | 12.5 × 4 g | 50 g |
| Coconut (1/5 each, Day/Night) | (10 + 1.5 + 2×0.5) × 0.2 = 2.5 | order 3 coconuts |

The test suite must reproduce this table exactly.

## BR-6 Order, limits and approval
- BR-6.1 One order per window, split by supplier. Diets and Extras columns kept separate (Circ. para 10.7).
- BR-6.2 Monthly limit (Circ. para 10.10, Sch. 16): month-to-date ordered + this order vs approved limit per item. ≥ 90 % → amber note. > 100 % → line needs reason + Procurement Board approval reference before submit.
- BR-6.3 Price estimate = qty × price list (Circ. para 10.8). Shown as one total on the approval screen.
- BR-6.4 Submitter ≠ approver. Approver must hold the Approving Officer role (Circ. para 9.4).
- BR-6.5 Approver can Approve or Return with reason. Returned → Draft.
- BR-6.6 Only after approval are suppliers emailed (Thesis Table 4.5 #8). No automatic send of unapproved orders, ever.
- BR-6.7 Emergency top-up order: for late admissions or shortages; same approval, marked Emergency, queue sorted first.
- BR-6.8 Paper during parallel run: printed Health 730 A carries an approval stamp line for wet signature.

## BR-7 Receiving and shortages
- BR-7.1 Receiving user ≠ submitter and ≠ approver of that order (Circ. para 11.1).
- BR-7.2 Received < ordered or rejected → Shortage Register entry (Health 945) with reason (Circ. para 12.11). Later supply updates the entry.
- BR-7.3 Substitutes: only Sch. 1 nominated substitutes; price ≤ ordered item; within scale quantity (Circ. para 12.14–12.15).
- BR-7.4 Quality hints shown at receipt: egg ≥ 45 g; coconut average 850 g, else extra coconuts to make weight (Circ. para 12.2); bread loaf ≥ 450 g (Circ. para 12.5); ripe plantain ≥ 3" × 1½" (Circ. para 12.3).
- BR-7.5 Supplier statement for the month: ordered, received, shortages, cheaper-substitute differences to recover (Circ. para 18.2).

## BR-8 Kitchen
- BR-8.1 Distribution chart (ward × diet × meal) available before 2.00 p.m. (Circ. para 13.1).
- BR-8.2 No leftovers are recorded or deducted. The hospital orders exact quantities and cooks all ingredients (v1.2, A-19). Circ. para 16.1–16.2 not implemented.
- BR-8.3 Donations (Circ. para 19), two steps:
  1. **Diet Clerk records** the donation: donor name, date, items (Sch. 1 item, or Other + specified name), quantity and unit, optional ward (donor's request). Raw or packed food only; cooked food is not accepted (no option exists). Packed food needs Head of Institution approval (Circ. para 19.2) — clerk ticks "Approved by Head of Institution".
  2. **Kitchen confirms receipt**: received quantity per item and optional note. Status: Recorded → Received (full/part) → Applied to order.
- BR-8.4 Only kitchen-confirmed quantities are deducted, once, from the next order for that item; an Other item that is not a Sch. 1 item is not deducted (kept for record and appreciation letter).
- BR-8.5 Letter of appreciation (Circ. para 19) printable by the clerk; copy to Diet Stewardess. Separate donation register report.

## BR-9 Minor employees (P2)
- BR-9.1 Eligible only with approved application (Sch. 18).
- BR-9.2 Overseer marks daily; leave and off days = no diet (Circ. para 6.7, 8.3.2).
- BR-9.3 Recovery Rs. 10.00/month (Circ. para 6.3). Ordered but not taken → cost of raw provisions + other costs shown for recovery (Circ. para 6.6).
- BR-9.4 Rice served 130 g raw (≈ 390 g cooked) per employee (Circ. para 15.3).

## BR-10 Scale data control
- BR-10.1 Scales are seeded from `reference/seed_data/`. Status of every seeded value starts as "Transcribed — verify".
- BR-10.2 Go-live requires an Administrator and a second senior user (FMC member) to sign off scale verification against the paper circular.
- BR-10.3 Scales cannot be edited in normal screens. A new circular version is imported as a new effective-dated version; old orders keep the version they used.

## BR-14 "Other" options (v1.2)
- BR-14.1 Any list with an "Other" choice reveals a "Please specify" text field.
- BR-14.2 The field is mandatory (3–200 characters). Client and server both reject an empty value with: "You chose Other. Please say what it is."
- BR-14.3 The specified text is stored with the choice, shown in lists and reports as "Other: <text>", and audited.

## BR-11 Doctor reminder before cut-off (v1.1)
- BR-11.1 At cut-off minus the reminder lead time (default 15 minutes, setting `diet_reminder_minutes`) the system checks every ward for present patients without an active diet (excluding ND and patients admitted after the count).
- BR-11.2 For each such ward, every Medical Officer assigned to the ward receives one email and an in-app banner: ward, window closing time, bed numbers and BHT numbers, and a link to the ward board. **No patient names** in the email (15_SECURITY).
- BR-11.3 If an MO has no email address, the reminder is in-app only and the Diet Clerk's Today screen shows "Dr X has no email — reminder not emailed".
- BR-11.4 At cut-off, patients still without a diet are frozen as "No diet — not ordered". They get no hospital meal from that window. The diet sheet and the ward meal check show them as "No diet entered by cut-off".
- BR-11.5 Each reminder is logged (to whom, when, beds listed) with outcome per bed: diet entered before cut-off, or not ordered.
- BR-11.6 A diet entered after cut-off applies to the next window. The emergency top-up order (BR-6.7) remains available to the Diet Clerk if the hospital decides to feed the patient.

## BR-12 Ward meal check (v1.1)
- BR-12.1 For each ward and meal, the expected list comes from the frozen snapshot: count per diet code group and portion (normal mode) or per packet type (special situation).
- BR-12.2 The Nursing Officer records, per line: received count, and whether the kind was correct. "All received as ordered" fills every line with the expected count and correct kind in one tap.
- BR-12.3 Received time is set automatically. Received later than meal time + 30 minutes (setting `meal_late_after_minutes`) is flagged "late".
- BR-12.4 Any difference (fewer, more, wrong kind, late) creates a Ward Meal Difference entry with optional note and alerts the kitchen and the Diet Clerk in-app.
- BR-12.5 A meal not checked within 2 hours of meal time shows "Not checked" on the log; no automatic assumption of receipt.
- BR-12.6 Entries cannot be edited after 24 hours; corrections are added as new entries (audit).

## BR-13 Special situation and ready-made meals (v1.1)
- BR-13.1 Only the Diet Clerk declares, extends or ends a special situation. Reasons: shutdown/curfew, pandemic, travel restrictions, staff shortage, kitchen breakdown, Other (mandatory text, BR-14). Each action is audited.
- BR-13.2 A declaration covers a period (from/to), meals (morning, lunch, dinner, or all) and wards (all or selected). Only windows whose cut-off falls inside the period are affected.
- BR-13.3 A ready-made meal order can only use a standby arrangement that is active on the delivery date (contract valid, vendor active). If none is active, the system blocks the order and tells the clerk to ask the Administrator.
- BR-13.4 Packet counts: for each affected window and meal slot, count patients who receive that slot (home meals and ND excluded, BR-2.4) by packet type. Diet type → packet type comes from the arrangement mapping. Half diet and paediatric measures map to the "half / child" packet where one exists; otherwise to the full packet with a note. Each patient = 1 packet per meal (no fractions).
- BR-13.5 Patients whose diet type has no packet mapping (e.g. liquid diet) are listed as "Arrange separately"; the clerk chooses: keep in the raw-provision order (kitchen prepares) or add as named extra items.
- BR-13.6 Extra items: milk for patients who take milk (Circ. para 17.1 quantities, converted to the vendor's unit, e.g. packets), MO extras (BR-2.5), and items the arrangement marks "not included in packets" (e.g. bananas).
- BR-13.7 For affected meals the raw-provision order lines are not generated; unaffected meals continue normally (mixed mode).
- BR-13.8 Approval is required (Circ. para 9.4). Order type URGENT_READY_MADE; Approving Officers are emailed at once; queue shows it first.
- BR-13.9 Vendor email after approval: hospital, situation reference, delivery date/time and place, table of meal × packet type × ward counts and totals, extra items, contact person; PDF + Excel attached. No patient names.
- BR-13.10 Kitchen receiving: packet counts per type; short or unsuitable packets → Shortage Register (BR-7.2). Then ward distribution by packet type; nurses confirm via BR-12.
- BR-13.11 Cost estimate = packets × packet price + extras × price; counted against the monthly budget view (not item limits) [NEEDS INPUT: which budget line is charged].

## Exception handling
| Situation | System behaviour |
|---|---|
| Cut-off passes, ward unconfirmed | Freeze anyway, red flag, block submit until reviewed |
| Server down at cut-off | On restart, rebuild snapshot from effective-dated diets as at cut-off time; log it |
| Supplier email fails | Retry at 1, 5, 15 min; then show "Phone supplier" with printable order; log |
| Supplier has no email | Print / phone; log as Phoned |
| Patient without diet at cut-off | Not ordered; listed for MO; top-up option |
| Diet changed after freeze | Applies to next window; shown as "changes for next window" |
| Reminder email fails | In-app banner still shown; logged; no retry after cut-off |
| No active standby arrangement in a special situation | Block ready-made order; banner to Admin and Clerk; raw-provision order still possible |
| Standby vendor cannot supply (phone/email reply) | Clerk marks order "Vendor declined"; switches to backup vendor if set; else emergency procurement outside system, logged |
