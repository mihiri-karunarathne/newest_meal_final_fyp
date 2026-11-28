# Changes in v1.1

Owner request (this version). v1.0 files are kept unchanged in `DietDesk_Agent_Build_Package.zip`.

| Feature | Summary | Where |
|---|---|---|
| Diet reminder | Email + banner to ward MOs 15 min before each window closes, listing beds without a diet. Missing at cut-off → not ordered, no hospital meal that window | BR-11, M2/M12, REM-01..05, US-13, S-23 |
| Ward meal check | Nurses confirm meals received per ward and meal (count, kind, time); differences alert kitchen and clerk; Ward Meal Receipt Log | BR-12, M13, WMC-01..06, US-14, S-20 |
| Special situations | Clerk declares shutdown/pandemic/travel/staff/kitchen situation; system orders ready-made meal packets + extras from a pre-arranged standby vendor; approval kept; kitchen receives and distributes; nurses confirm | BR-13, M14, CON-01..10, US-15/16, S-21/22 |

Updated files: 02, 03, 04 (folder 01); 06, 07, 08; 09, 10; 12, 13; 15, 16, 17; 19; 20; ASSUMPTIONS (A-14..18, Q-15..18); seed `settings_defaults.csv`; prototype.
