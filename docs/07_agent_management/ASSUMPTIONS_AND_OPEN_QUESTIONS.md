# Assumptions and Open Questions (initial)

The agent copies this file to `docs/records/` and maintains it. Owner answers go in the "Answer" column.

## Assumptions (used until the owner says otherwise)
| ID | Assumption | Basis | Impact if wrong |
|---|---|---|---|
| A-01 | Sch. 2 "Day/Night" items split 50 % lunch / 50 % dinner | Sch. 2 column headings; circular silent on split | Home-meal deductions for V/N, V/D |
| A-02 | Sch. 2 morning rice (75 g) is a "morning meal" slot served with morning tea | Sch. 2 note; para 14.3 lists only tea, lunch, dinner | Window A content |
| A-03 | Ripe banana is served with lunch | Para 14.3 (main items with lunch) | V/N deduction |
| A-04 | Egg/fish/meat/dry fish served with lunch only | Para 14.3 | V/N deduction |
| A-05 | V/ND patients still receive morning tea, morning meal, evening tea | Para 7.3 example covers lunch and dinner only | Small quantities |
| A-06 | Half diet halves every Sch. 2 item including milk | Para 5.2.1 "half of the diet scales" | Milk quantity |
| A-07 | Order quantity is rounded up to supplier's order unit once per line | Prevents shortage; circular silent | Slight over-order |
| A-08 | Default order mode = two orders (12:00 main, 07:00 lunch count) | Thesis §4.5.1 recommendation | Configurable |
| A-09 | A diet day's variant (V/E/F/MCF/DF) applies to all its slots, incl. next-day lunch | Para 2 diet day definition | Lunch protein |
| A-10 | Paying patients: MO picks a scale; system only checks the daily cost limit | Para 5.10.1 gives limits, not scales | — |
| A-11 | Users sign in with username (not email) | Many staff lack official email | — |
| A-12 | English UI first; Sinhala/Tamil strings added later | Scope control | — |
| A-13 | Generic "Vegetable"/"Green vegetable" lines split equally across items chosen in the monthly vegetable programme | Para 5.1.4; BR-3.5 | Item mix |

| A-14 | Diet reminder goes to every MO assigned to the ward; one email per MO per window | v1.1 request | Who gets emailed |
| A-15 | Ward meal check is per ward × meal × diet group (not per patient) | Keeps nurse task to one screen | Granularity of log |
| A-16 | Ready-made meals: one packet per patient per meal; half/paediatric → half/child packet where defined | v1.1 request | Packet counts |
| A-17 | Morning tea and milk are extras in packet mode unless the vendor supplies a breakfast packet | Vendor packets usually exclude tea/milk | Extras list |
| A-18 | Ready-made orders still need Approving Officer approval (urgent queue) | Circ. para 9.4 | Speed in emergencies |
| A-19 | No kitchen leftovers: exact quantities ordered and fully cooked; Circ. para 16 kitchen book not implemented | Owner confirmation (v1.2); Thesis §4.4 | If leftovers occur, add back as P2 |
| A-20 | Approving Officer = Head of Institution, DD (Finance) or Hospital Secretary only (not PHI) | Circ. para 9.4 | Role assignment |

## Open questions [NEEDS INPUT]
| ID | Question | Why it matters | Agent's temporary default |
|---|---|---|---|
| Q-01 | Para 4 maps High protein → Sch. 8/9 and High protein/high energy → Sch. 13, but schedule titles are reversed. Which is correct? | Wrong scale for two diet types | Follow para 4 numbering; flag on scale screen |
| Q-02 | Milk: para 17.2 says 1 kg powder → 8,520 ml; para 17.1 implies 28 g → 224 ml (8,000 ml/kg). Which ratio? | Milk powder quantity | Use 25 g / 28 g per patient (para 17.1) |
| Q-03 | Sch. 2 column read as "Corn piece", 30 g, night. What item is it? | One Sch. 2 line | Excluded from calculation until confirmed |
| Q-04 | Sch. 15 grain unit printed "Ml." — grams? | Employee order | Treat as grams, flagged |
| Q-05 | Sch. 1 item 1037 "Sage" and 6044 "Lentils" (substitutes Thriposha etc.) — correct names? | Item master | Keep as printed, flagged |
| Q-06 | Sch. 3 serials differ from Sch. 1 (garlic printed 1018, Sch. 1 4018) — confirm mapping | Spice ordering | Map by name to Sch. 1 |
| Q-07 | Para 5.1.3 refers to "Schedule 17" for the weekly programme, but Sch. 17 is the FMC. Para 22 numbering differs from para 4/5. Is there a missing schedule? | Programme format | Use para 5.1.2 rules |
| Q-08 | Paediatric (Sch. 4) values — verify all four measures against the original (scan is poor) | Child diets | Status "Transcribed — verify" |
| Q-09 | Data retention periods for orders, audit, patient records | Retention jobs | 7 years, anonymise after |
| Q-10 | Production server, DNS name, TLS certificate source, image registry, backup off-site target | Deployment | Staging only until answered |
| Q-11 | Recovery targets (RTO 4 h, RPO 24 h acceptable?) | Backup frequency | As stated |
| Q-12 | Format of the FMC monthly vegetable programme (items per day? shares?) | Item resolution | Equal split |
| Q-13 | Applicable hospital/Ministry ICT policy; named holders of backup keys | Security compliance | — |
| Q-14 | Which hospital and how many wards/beds for first deployment | Seed and performance targets | 1,500-bed capacity target |
| Q-15 | Which budget line is charged for ready-made meals, and is there a per-packet price ceiling? | Cost check | Show cost, no limit |
| Q-16 | Should a patient with no diet at cut-off really get nothing, or a default normal diet? (Current rule: nothing, per owner request; emergency top-up possible) | Patient welfare | No meal |
| Q-17 | Should nurses in charge also get the 15-minute reminder? | Reminder reach | MOs only |
| Q-18 | During a special situation, may an approving officer approve remotely (email link) if not on site? | Approval speed | In-app only |
