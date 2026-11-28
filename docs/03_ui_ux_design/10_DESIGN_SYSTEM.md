# 10 Design System

Implemented as Tailwind theme tokens + shadcn/ui components restyled to these values. Source of truth for values: this file; visual reference: `prototype/ui-prototype.html`.

## Identity
Calm, clinical, legible. Ward green from public-hospital signage; turmeric for "time" and "attention" (the kitchen's colour). One family, chosen for legibility for low-vision and low-confidence users.

## Colour tokens
| Token | Light | Dark | Use |
|---|---|---|---|
| `bg` | #F3F6F4 | #0E1916 | Page |
| `surface` | #FFFFFF | #15231F | Cards, panels, tables |
| `sunken` | #E9EFEB | #1B2C27 | Table headers, rails, chips |
| `line` | #D3DCD6 | #2B403A | Borders |
| `text` | #14302A | #E4EEEA | Body text |
| `muted` | #55706A | #9DB5AE | Secondary text |
| `primary` | #1F6B57 | #5FBF9F | Primary buttons, selected states, diet codes |
| `primary-soft` | #DCEDE6 | #1D3A31 | Selected backgrounds |
| `turmeric` | #C98F0A | #E8B84A | Cut-offs, focus ring, attention |
| `turmeric-soft` | #FBF0D3 | #3A2F14 | Lead panel (action needed), near-limit rows |
| `alert` | #B3261E | #F08A80 | Errors, over-limit, diet needed |
| `alert-soft` | #F9E1DE | #3D1F1C | Error backgrounds |
| `ok` | #2E7D4F | #7FD39F | Confirmed, received |
| `ok-soft` | #DDF0E3 | #1C3527 | Success backgrounds |

Rules: colour always paired with a word or icon. Turmeric is never used for errors; red is never used for "time".

## Typography
- Family: **Atkinson Hyperlegible** (400, 700), fallback `Segoe UI, system-ui, sans-serif`; Sinhala/Tamil fallback Noto Sans Sinhala / Noto Sans Tamil.
- Numbers: `font-variant-numeric: tabular-nums` in tables, counts, money.

| Style | Size / line height / weight |
|---|---|
| H1 | 28 / 1.2 / 700, letter-spacing −0.015em |
| H2 | 20 / 1.3 / 700 |
| Body | 17 / 1.5 / 400 |
| Small / meta | 14–15 / 1.4 / 400, `muted` |
| Lead number | 52 / 1 / 700 (40 on phones) |
| Diet code on bed card | 22 / 700, `primary` |

No all-caps labels. Sentence case everywhere.

## Spacing and shape
- 4 px grid: 4, 8, 12, 16, 20, 24, 32, 40.
- Radius: 6 (inputs), 10 (buttons, tiles, bed cards), 16 (panels, row lists, tables). Hierarchy by radius; not one radius everywhere.
- Shadows: none, except dialogs and side panel. Separation by borders and background.

## Components
| Component | Spec |
|---|---|
| Button | Min height 44, padding 10×18, radius 10, weight 700. Variants: primary (filled), default (outlined), danger (red outline), small (36). Disabled 45 % opacity + tooltip with reason |
| Link button | Underlined `primary` text; used for "How was this worked out?" |
| Day strip | 6 a.m.–6 p.m. rail; completed part filled `primary`; events = time above, dot, label below; cut-offs have larger turmeric ring; red "Now" line. < 600 px: chip list |
| Lead panel | `turmeric-soft` (action) / `ok-soft` (all good) / `alert-soft` (returned or failed); big number left, sentence, one action right |
| Row list | Surface card, rows divided by `line`; title bold, meta muted; badge + action right |
| Bed card | Min 190 × 104; bed + BHT small, name bold, age small, diet code big at bottom. Needs-diet: 2 px `alert` border, `alert-soft` fill |
| Side panel | Right, 560 px (full on phones), header/body/footer; footer holds result preview + primary action |
| Diet tile | 2-column grid; name bold + schedule muted; selected = 2 px primary border + soft fill; `aria-pressed` |
| Segmented control | Joined buttons; selected filled primary |
| Switch row | Label + one-line consequence ("Hospital lunch is not ordered") + switch on right |
| Table | Header `sunken`, 14 px muted bold; numbers right-aligned; row flags: near limit `turmeric-soft`, over limit `alert-soft`; wrapped in horizontal-scroll container |
| Supplier section | Collapsible; summary shows supplier, item count, flags, subtotal; auto-open when flagged |
| Badge | Pill, 13 px bold: neutral, warn, bad, good — always with words |
| Dialog | 680 px max, radius 16, title + body + right-aligned actions |
| Chip | Pill toggle for recipients |
| Toast | Bottom centre, inverse colours, 3 s, `aria-live=polite` |
| Step list | Numbered circles; done = tick on `ok-soft` |
| Form field | Label above (bold 15), input min height 44, help text muted below, error text `alert` below with icon |

| Other + specify (v1.2) | Appears under the choice when Other is picked; label "Please specify" + required marker; error text "You chose Other. Please say what it is." Built once as a shared `ChoiceWithOther` component used by every list |
| Situation banner (v1.1) | Full-width under top bar, `turmeric-soft` background, 4 px `turmeric` left border, bold first phrase, not dismissible |
| Check line (v1.1) | Expected count + received input + wrong-kind switch on one row; turns `ok-soft` when matched, `alert-soft` on difference |

## Icons
Lucide, 20 px, stroke 2, always with a text label in navigation and buttons.

## Notifications
In-app banner under the top bar for system events (cut-off soon, email failed, order waiting). One banner at a time, highest priority first, dismissible except cut-off warnings.

## Motion
Only in response to actions: side panel slide 220 ms, dialog fade 150 ms. Respect reduced motion.
