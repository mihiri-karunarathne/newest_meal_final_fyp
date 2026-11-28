# 09 UI/UX Design Specification

Visual and interaction reference: `prototype/ui-prototype.html` (open in a browser; use "Prototype — view as" to switch role). Build the production UI to match it. Where this document and the prototype differ, this document wins.

## 1 Principles
1. **Calculations stay behind the screen.** Users choose; the system counts. Every number shown is a result, with "How was this worked out?" for audit (patients × scale per diet code, deductions, rounding).
2. **One main message per screen** in the lead panel: what needs action, or a green tick when nothing does.
3. **Exceptions first.** Problem rows (no diet, unconfirmed, over limit) are coloured and listed first; normal rows stay neutral. Supplier sections with flags open automatically; others stay collapsed.
4. **Three screens or fewer per daily task** (Thesis NFR6).
5. **Paper names** for forms and codes; plain words for everything else. Sentence case. Buttons name the action ("Save diet", "Submit for approval", "Approve and send to suppliers").
6. **Built for tablets and low confidence:** 44 px minimum targets, 17 px base text, no hover-only actions, no hidden gestures, no jargon.

## 2 Layout
```
┌──────────────────────────────────────────────────────────────┐
│ DietDesk  Hospital name                        User · Role   │  top bar (sticky)
├───────────┬──────────────────────────────────────────────────┤
│ Today   2 │  H1 page title                                   │
│ Orders    │  one-line instruction                            │
│ Kitchen   │  [Day strip: 6 a.m. ── now ── 6 p.m. events]     │
│ Reports   │  [Lead panel: big number + sentence + action]    │
│ (≤4 items)│  [Main content: rows / bed grid / tables]        │
└───────────┴──────────────────────────────────────────────────┘
```
- Sidebar ≤ 4 items per role (08_WORKFLOW §3). Below 860 px it becomes a horizontal scroll bar under the top bar.
- Content max width 1180 px, left aligned.
- Side panel (right sheet, 560 px) for editing one record without leaving the list (diet entry, patient details).
- Dialogs only for: calculation breakdown, email, return reason, confirmation of irreversible actions.

## 3 Screens

| ID | Screen | Role | Lead message | Main content | Key actions |
|---|---|---|---|---|---|
| S-01 | Sign in | All | — | Username, password, "Show password" | Sign in |
| S-02 | Ward board | MO, NO | Beds needing a diet | Bed cards: bed, BHT, name, age, diet code + diet name; red card = diet needed | Tap bed → S-03; MO: "No change for remaining beds"; NO: Admit |
| S-03 | Diet panel | MO (edit), NO (view) | Code preview in footer | Diet tiles (10), portion Full/Half, switches: lunch from home, dinner from home, all from home, takes milk; extras picker | Save diet; NO: Ask MO for a diet, Discharge |
| S-04 | Admit patient | NO | — | BHT, name, age, sex, ward, free bed, foods to avoid | Admit patient |
| S-05 | Today | Clerk | Patients without diet + time to cut-off | Day strip; ward rows with status and issues | Confirm ward, View sheet, Preview the order |
| S-06 | Order | Clerk | State: draft / waiting / approved / returned | Summary facts (suppliers, items, cost, needs attention); over-limit reason fields; supplier sections → lines (item, serial, order qty, limit status, "How was this worked out?") | Submit for approval, Preview 730 A, Download Excel |
| S-07 | Calculation breakdown | All who see orders | — | Table: diet code, patients, each, total; deduction line; rounding result; source schedule | Close |
| S-08 | Approvals | Approving Officer | Waiting order or "Nothing waiting" | Facts: cost, patients vs last week, month-to-date vs limit bar, over-limit items with reasons; order lines | Approve and send, Return to clerk (reason), Print for signature |
| S-09 | Deliveries | Receiving | No approved order yet / delivery due | Lines: item, supplier, ordered, received input (blank by default), result badge | Save receipt |
| S-10 | Distribution chart | Kitchen, all view | — | Ward × meal: full + half portions | Print, Email |
| S-11 | Donations (v1.2) | Clerk records; Kitchen confirms | Donations waiting for kitchen | Clerk: donor, date, item (Sch. 1 or Other + specify), qty, unit, ward (optional), Head approval tick for packed food; list with status. Kitchen: list of waiting donations with received qty + note | Record donation, Print letter of appreciation; Confirm received |
| S-12 | Reports | All | — | Filters (date, ward); report rows with PDF, Excel, Email; scheduled emails; email log with Resend | PDF, Excel, Email, Edit schedule, Resend |
| S-13 | Email dialog | All | — | Contact chips, other address, format PDF/Excel/Both, note | Send email |
| S-14 | Setup | Admin | Steps left | Numbered checklist: hospital, wards/beds, users, suppliers/prices/limits, email test, scale verification (2 people), weekly programme | Edit, Send test email |
| S-15 | Times and orders | Admin | — | One/two orders, cut-off and delivery times, weekly programme table (patients, employees) | Save changes |
| S-16 | Users, wards, suppliers, prices, limits | Admin | — | Simple lists + side panel editor; Excel import (P2) | Add, Edit, Deactivate |
| S-17 | Diet scales (read-only) | All | Verification status | Scale tables per diet type with circular reference | Verify (sign-off), Import new circular version (Admin) |
| S-18 | Minor employees' diets (P2) | Overseer | Employees not marked | Employee rows with today's diet toggle | Mark, Confirm day |
| S-19 | Overview (P2) | Management | Today's patients and cost vs limit | Ward comparison, month trend | Export, Email |
| S-20 | Meal check (v1.1) | NO | Next meal to check, or differences reported | Meal tabs (evening tea, dinner, morning tea, lunch); expected lines (diet group or packet type × count); received input + "wrong kind" switch per line; note; log of today's checks | All received as ordered, Report difference |
| S-21 | Special situation (v1.1) | Clerk | Active situation banner or "Normal operation" | Declare form: reason chips, from/to, meals, wards; standby vendor card (contract, valid to, lead time); packet order preview: meal × packet type totals, per-ward table, extras, "Arrange separately" list | Declare and prepare order, Submit for approval (Urgent), Extend, End situation |
| S-22 | Standby meal arrangements (v1.1) | Admin | Active arrangement and expiry | Vendor details; packet types with linked diet types and price; extra items; backup vendor | Add, Edit, Deactivate |
| S-23 | Diet reminder email (v1.1; all emails in 13A and `prototype/email-previews.html`) | MO (email) | — | Subject "Ward 1: 2 patients need a diet before 12:00 noon"; ward, closing time, bed + BHT list, button "Open Ward 1"; footer: missing diets at cut-off are not ordered | — |

## 3a Special-situation banner (v1.1)
While a special situation is active, every user sees a persistent banner under the top bar: "Special situation: Pandemic — ready-made meals from Lanka Catering until 05/12, 12:00 noon." It cannot be dismissed. The Today screen and day strip label affected meals "Ready-made".

## 3b "Other" fields (v1.2)
Choosing Other in any chip group, select or segmented control immediately shows a "Please specify" input directly below, focused, marked required. The primary action stays disabled (with tooltip) until it has ≥ 3 characters. Server returns 422 `OTHER_REQUIRED` if bypassed.

## 4 Components
Defined in `10_DESIGN_SYSTEM.md`: top bar, sidebar, day strip, lead panel, row list, bed card, side panel, diet tile, segmented control, switch row, table, supplier section, badge, button, dialog, chip, toast, step list.

## 5 States (every screen)
| State | Behaviour |
|---|---|
| Loading | Skeleton rows matching final layout; never a blank page; no spinners over 1 s without text |
| Empty | Says what will appear and the next action ("Orders waiting for your approval appear here.") |
| Success | Toast naming the action's result ("Diet saved: V/N", "Approved. Emails sent to 3 suppliers.") |
| Error | Inline, next to the field or row; says what happened and how to fix it; no apology, no codes except a support reference for server errors |
| Read-only | Frozen or approved data shows a lock note: "Frozen at 12:00 noon. Changes apply from the next order." |
| Offline / server unreachable | Banner: "No connection. Your last change was not saved." Retry button |

## 6 Responsive behaviour
| Width | Behaviour |
|---|---|
| ≥ 1024 px | Sidebar + content; tables full |
| 600–1023 px (ward tablets) | Sidebar becomes top scroll bar; bed grid 2–4 columns; side panel full height |
| < 600 px | Day strip becomes chips list; rows wrap; tables scroll horizontally inside their own container; side panel full screen |

## 7 Accessibility (WCAG 2.2 AA)
- Contrast ≥ 4.5:1 text, 3:1 large text and UI; never colour alone (badges always have words).
- Full keyboard use; visible focus ring (3 px turmeric); Escape closes panels and dialogs; focus returns to the trigger.
- Labels on every input; `aria-pressed` on tiles, chips, segments; `aria-live` toast.
- Respect `prefers-reduced-motion` and light/dark preference.
- Language: English first; all strings in translation files for Sinhala and Tamil (P2). Use Noto Sans Sinhala / Noto Sans Tamil fallbacks.

## 8 Printing
Every report has a print stylesheet: A4, hospital name, form number (e.g. "Health 730 A"), date, page x of y, "Generated by [user] at [time]", signature lines where the circular requires them (730 A approval, 31 A and 32 A daily initials).
