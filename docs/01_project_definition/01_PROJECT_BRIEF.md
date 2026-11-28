# 01 Project Brief

## Name
**DietDesk** — Hospital Diet & Meal Management System (working name).

## Description
A web system for a Sri Lankan public hospital. Doctors record each patient's diet once, at the bedside. The system turns diets into ingredient quantities using the circular's diet scales, prepares the provisions order (Health 730 A), routes it for approval, emails it to suppliers, and records receipt, shortages and kitchen distribution. Every form the circular requires can be printed, exported and emailed.

## Problem
Source: Thesis §1.2, §4.1.7, §4.1.8.
- A clerk walks 6–7 wards between 7.00 and 10.30 a.m. copying diets from Bed Head Tickets (BHT).
- Totals are read aloud, written down and calculated by hand from printed scales. Arithmetic and transcription errors occur.
- Patients admitted after the clerk's visit miss the order.
- Approval, monthly supply limits (CR book) and shortage registers are paper-only and hard to audit.

## Why build it
- Remove the ward walk and hand calculation.
- Accept diet changes up to the cut-off.
- Keep every control the circular requires, with a time-stamped audit trail.

## Target audience
Hospital staff with mixed computer confidence. 47% of surveyed staff were only slightly or not confident with computers (Thesis §4.1.5). The system must work for a non-technical user after a short briefing.

| Role | Daily task |
|---|---|
| Medical Officer | Set diets, extras and home-meal marks on the ward round |
| Nursing Officer | Admit, transfer, discharge patients |
| Diet Clerk | Confirm wards, review and submit the order |
| Approving Officer | Approve the order (Head of Institution / DD Finance / Hospital Secretary) |
| Kitchen / Receiving Officer | Receive provisions, record shortages, follow the distribution chart |
| Overseer | Mark minor employees' diets |
| Administrator | Users, wards, suppliers, prices, limits, times |
| Management (Director, Food Management Committee) | Reports |

## Objectives
1. One diet entry per patient per decision; no re-copying.
2. Ingredient quantities calculated automatically and exactly from Sch. 2–15.
3. Order approved by an authorised officer before any supplier receives it (Circ. para 9.4).
4. Every circular form available as PDF, Excel and email.
5. Each role completes its daily task in three screens or fewer (Thesis NFR6).

## Expected outcome
A running, tested, deployed web application, ready for a supervised parallel run against the paper process (Thesis §7.5.1).

## Platforms
Web, responsive. Desktop PCs in offices, tablets on wards and in the kitchen. No install on client devices.

## References
- MOH General Circular 01-21/2015 (primary rule).
- Thesis: *Web-Based Patient Diet & Meal Management System for Public Hospitals*, H.M.M.P. Karunarathne, KDU, 2026 — prior prototype (Next.js, PostgreSQL, Prisma) and 15 compliance gaps (Thesis Table 4.5) this build must close.

## Known limitations
- Single hospital per installation.
- No link to clinical record systems.
- The scanned circular is partly unclear; transcribed scales must be verified by the hospital before go-live (see `05_REFERENCE_MATERIALS.md`).
- Patients admitted after a cut-off are still missed for that window; the system flags them for a top-up order (Thesis §7.4).
