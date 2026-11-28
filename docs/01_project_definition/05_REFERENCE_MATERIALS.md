# 05 Reference Materials

## Source documents (`reference/source_documents/`)
| File | Use |
|---|---|
| MOH_General_Circular_01-21-2015.pdf | Legal rules, diet types, schedules 1–18, forms. Scanned; schedules on rotated pages |
| Thesis_Patient_Diet_Meal_Management_System.pdf | As-is/to-be process (Ch. 4), roles, earlier data model (Fig. 4.10), compliance gaps (Table 4.5), worked scenario (§6.2.1), limitations (§7.4) |

### Circular page map (PDF page → content)
| PDF pages | Content |
|---|---|
| 3–21 | Paragraphs 1–22 |
| 23–43 | Sch. 1 food items, specifications, substitutes |
| 45 | Sch. 2 normal full diet scale |
| 47 | Sch. 3 curry stuff per portion |
| 49 | Sch. 4 paediatric diet |
| 51–55 | Sch. 5–6 long-term patients' weekly diet |
| 57–59 | Sch. 7 long-term recipes (per 100 patients) |
| 61 | Sch. 8 high protein / high energy weekly |
| 63–65 | Sch. 9 high protein food list |
| 67–69 | Sch. 10 diabetic weekly |
| 71 | Sch. 11 diabetic rules |
| 73–75 | Sch. 12 kidney weekly |
| 77 | Sch. 13 high protein |
| 79 | Sch. 14 liquid diet |
| 81 | Sch. 15 minor employees' half diet |
| 83–89 | Sch. 16 CR book (monthly limit) specimen |
| 91–93 | Sch. 17 Food Management Committee |
| 95 | Sch. 18 minor employee application |

## Seed data (`reference/seed_data/`)
Transcribed by hand from the scanned circular. **Every value must be verified against the PDF before go-live (BR-10.2).**

| File | Content | Status |
|---|---|---|
| diet_types.csv | Diet type codes, names, schedules | Transcribed |
| food_items_schedule1.csv | about 160 items, groups 01–06, nominated substitutes | Transcribed — verify (scan alignment of substitute column) |
| scale_normal_full_schedule2.csv | Per patient per diet day, with slot | Transcribed — verify; one item unclear |
| spices_schedule3.csv | Curry stuff grams per portion | Transcribed — serial numbers in Sch. 3 differ from Sch. 1 (noted in file) |
| scale_paediatric_schedule4.csv | Measures 1–4 | Transcribed — verify (rotated, low-quality scan) |
| scale_minor_employees_schedule15.csv | Half diet per employee | Transcribed — verify |
| special_diet_rules.csv | Sch. 11, 13, 14 rules and items | Transcribed |
| portion_factors_schedule3.csv | Curry portion factors by diet | Transcribed |
| settings_defaults.csv | Meal times, cut-offs, paying-ward limits, milk rules | From circular + thesis |

**Not transcribed — agent task with verification flag:** weekly menus Sch. 5, 6, 8, 10, 12 and recipes Sch. 7. Transcribe from PDF pages above into the same scale format (diet type, weekday, slot, item, qty, unit), mark status "Transcribed — verify". Where an item has no quantity (e.g. "Leafy mallum" in Sch. 5), use the Sch. 6 grams if listed; otherwise mark [NEEDS INPUT].

## UI reference
- `03_ui_ux_design/prototype/email-previews.html` — rendered sample of every email, grouped by receiving role (v1.3).
- `03_ui_ux_design/prototype/ui-prototype.html` — clickable prototype. Open in a browser. Visual and interaction reference for every main screen.
- Thesis Fig. 4.9 and Fig. 5.2–5.9 — earlier screens (reference only; this package's prototype replaces them).

## Forms to reproduce (print layouts)
Health 26 (BHT, diet column — reference only), Health 31, 31 A, 32, 32 A, 152, 202, 730 A, 893, 894, 945, 957 (Circ. para 20). Printed versions keep the form number in the header.

## Similar systems (Thesis §2.3)
Electronic bedside meal ordering in hospitals abroad; none implements this circular. Use only as general UX reference.

## External APIs
SMTP (hospital or government mail server) for email. No other integrations.

## Constraints
- Free and open-source software only; no licence costs (Thesis §4.1.4).
- Runs on one hospital server; browsers on existing PCs and tablets.
- Sri Lanka Personal Data Protection Act No. 9 of 2022 applies to patient data.
