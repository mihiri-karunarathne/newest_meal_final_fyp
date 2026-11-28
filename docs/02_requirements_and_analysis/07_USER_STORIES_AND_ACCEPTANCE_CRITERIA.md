# 07 User Stories and Acceptance Criteria

Format: story → acceptance (Given/When/Then) → negative/edge cases → trace.

## US-01 Set a diet on the ward round (MO)
As a Medical Officer, I want to set each patient's diet with a few taps so the ward round is not slowed down.
- Given I am MO for Ward 1, when I open Ward 1, then I see all beds with current diet codes and "Diet needed" beds first.
- When I tap a bed, choose "Diabetic" and "Lunch from home", then the code shows the correct "/N" form and saves on "Save diet".
- When nothing changed for most beds, "No change for remaining beds" confirms them in one tap.
- Negative: a Nursing Officer opening the same bed sees the diet read-only and a "Diet needed" button only.
- Edge: patient aged 8 → Paediatric measure 1 suggested; MO may pick Normal half.
- Edge: Liquid diet active > 3 days → reminder banner.
- Trace: DIT-01..10, BR-2.

## US-02 Admit a patient (NO)
- Given a free bed, when I enter BHT, name, age and save, then the bed shows the patient with "No diet yet".
- Negative: duplicate BHT → "BHT 1234 is already admitted in Ward 3, bed 12."
- Edge: admission after cut-off → patient marked "late — next window or top-up".
- Trace: PAT-01, BR-4.4.

## US-03 Confirm wards before cut-off (Clerk)
- Given Today screen, when wards are ready, then each shows a green tick and "Confirm".
- When tally mismatches, then confirm is disabled with "Bed 7: patient present, no diet entry".
- Edge: a diet changes after confirmation → "1 change since confirmed", one tap reconfirms.
- Trace: DAY-02, DAY-03, BR-4.

## US-04 Automatic freeze (System)
- Given cut-off 12:00, when the time passes, then the snapshot is created within 60 s, wards become read-only for that window, and the order draft appears.
- Edge: server was down 11:50–12:20 → snapshot rebuilt as at 12:00; audit entry "recovered freeze".
- Trace: DAY-04, DAY-05.

## US-05 Review and submit order (Clerk)
- Given a draft order, I see suppliers with item counts and only flagged lines expanded.
- When a line is over the monthly limit, then I must enter reason and Procurement Board reference before "Submit for approval" is enabled.
- When I open "How was this worked out?" on Rice, then I see patients × scale per diet group, deductions and rounding.
- Trace: ORD-01..04, BR-5, BR-6.

## US-06 Approve order (Approving Officer)
- Given an order awaiting approval, I see total estimated cost, monthly limit position, change vs yesterday and flags on one screen.
- When I approve, then each supplier is emailed within 2 minutes and the order shows "Sent" per supplier.
- When I return it, a reason is required and the clerk sees it.
- Negative: I submitted this order → "You submitted this order. Another approving officer must approve it."
- Trace: ORD-05, ORD-06, BR-6.4.

## US-07 Receive provisions (Receiving Officer)
- Given today's 2.00 p.m. delivery, I enter received quantities; short lines turn amber and create Shortage Register entries.
- Negative: approver of the order tries to receive → blocked with reason.
- Edge: supplier brings a nominated substitute at lower price → accepted; higher price → blocked.
- Trace: REC-01..04, BR-7.

## US-08 Kitchen distribution (Diet Stewardess)
- Given a frozen window, I see a chart: ward × diet × meal counts, printable.
- (v1.2) No leftovers are entered.

## US-08a Donations (Clerk → Kitchen) — v1.2
- Given a donor brings 25 kg red raw rice, when I (Clerk) record it, then it shows "Waiting for kitchen".
- When the kitchen confirms 25 kg received, then the next order shows "− donation 25 kg" on rice.
- When the donation is an item not in Schedule 1, I choose Other and must type its name; it is recorded but not deducted.
- Negative: cooked food cannot be chosen; packed food needs "Approved by Head of Institution".
- Trace: KIT-01, KIT-02.

## US-09 Export and email a report (any role)
- Given any report, when I click Email, choose "FMC members" and PDF, add a note and send, then recipients receive it and the email log shows "Delivered to server".
- Negative: SMTP down → "Email not sent. The mail server did not respond. We'll retry at 12:05." Retry visible in log.
- Trace: RPT-01..05.

## US-10 Configure the hospital (Admin)
- First run wizard: hospital name → wards and beds → users → suppliers → SMTP test → order mode → scale verification. Can resume later.
- Negative: admin tries to edit a diet scale → no edit control; "Scales follow the circular. Import a new circular version to change them."
- Trace: SET-01..11.

## US-11 Weekly programme (Admin on FMC decision)
- When I set 7 days, the system warns if vegetable days ≠ 1 and suggests the cheapest protein for flexible days.
- Programme exported to PDF and emailed to distribution list (BR-3.4).

## US-12 Minor employees (Overseer) — P2
- Overseer marks attendance-based diets per unit; leave days default to no diet; daily totals signed off.

## US-13 Diet reminder (MO) — v1.1
As a Medical Officer, I want a reminder before the order closes so no patient misses a meal by mistake.
- Given 2 patients in Ward 1 have no diet at 11:45, then I receive one email "Ward 1: 2 patients need a diet before 12:00 noon" listing beds 17 and 18 with BHT numbers and a link, and see a banner in the app.
- When I set both diets before 12:00, then the reminder log shows "Diet entered" for both beds.
- When a diet is still missing at 12:00, then that patient is frozen as "No diet — not ordered" and gets no hospital meal from that window.
- Negative: MO without email → no email; clerk sees "Dr X has no email address".
- Trace: REM-01..05, BR-11.

## US-14 Check meals on the ward (NO) — v1.1
- Given dinner arrives on Ward 1, when I open Meal check, then I see expected lines (e.g. "V full × 12, V half × 3").
- When everything is correct, "All received as ordered" logs it with time.
- When 2 half portions are missing and one diabetic meal is the wrong kind, I enter received 1 for V half and mark diabetic "wrong kind" with a note; the kitchen and clerk are alerted.
- Edge: arrival 6:15 p.m. for 5:30 dinner → flagged late.
- Trace: WMC-01..06, BR-12.

## US-15 Special situation: order ready-made meals (Clerk) — v1.1
As a Diet Clerk, when suppliers cannot deliver or the kitchen lacks staff, I want to switch to ready-made meal packets from the pre-arranged vendor.
- Given an active standby arrangement, when I declare "Pandemic — staff shortage" for 29/11–05/12, all meals, all wards, then a banner appears for all users and the next window creates a ready-made meal order instead of raw provisions.
- The order shows packets by meal and type (e.g. Dinner: Normal rice & curry 48, Half/child 9, Diabetic 6) per ward, plus extras (milk packets 58, bananas 63).
- Liquid-diet patients appear under "Arrange separately"; I choose "Kitchen prepares" for them.
- After approval, the vendor receives an email with the packet table and extras; kitchen receives packets and distributes; nurses confirm on Meal check.
- Negative: no valid arrangement → "No standby meal arrangement is active for 29/11/2026. Ask the administrator to add one."
- Trace: CON-01..10, BR-13.

## US-16 Standby arrangement (Admin) — v1.1
- I add vendor, contract reference, validity, lead time, packet types with linked diet types and prices, extra items, backup vendor; the Setup checklist shows "Standby meal arrangement ✓".

## US-17 "Other" needs a description (all roles) — v1.2
- Given any list with Other, when I choose Other, then a "Please specify" field appears and Save stays blocked until I type at least 3 characters: "You chose Other. Please say what it is."

## Edge-case catalogue (must have tests)
Patient discharged 11:59 vs 12:01 · transfer across wards between tally and cut-off · paediatric age birthday during stay · HE diet with only one protein item · two orders mode with V/N patient (lunch window excludes, evening window includes) · coconut rounding · month boundary for limits · price list period change mid-month · supplier with no email · same user holding Clerk + Receiving roles · DST not applicable (Asia/Colombo) but timezone conversion tested · reminder sent then diet entered 11:59:50 (included) · special situation covering only dinner (mixed order) · special situation ending mid-diet-day · patient with lunch from home in packet mode (no lunch packet) · arrangement expiring during a declared situation.
