# Bloom for pregnancy: plan (v2)

Dec 11, 2026 · updated with Kylee's answers. Nothing built yet.

## Design rules for every pregnancy screen

- **Picture first, words second.** Each card shows one picture or number and one short line. Everything else sits in a fold you open.
- **A copy budget.** Today, unopened, fits roughly 60–80 words below the hero. If a card needs a paragraph, the paragraph goes in a fold or in Ask.
- **Ask is the way to go deeper.** Each card ends with one small "Ask about…" chip that opens Ask with the question already written (`#/ask/<question>`, which already works). These replace explanatory copy rather than adding to it.
- Plain and warm (CLAUDE.md rule 6), no diagnosis (rule 5).

## What's worth tracking in pregnancy, honestly

The numbers that matter medically (blood pressure, weight gain, urine, baby's growth) get measured at appointments. At home, the things that actually help are:

| Thing | Why it matters | Where it lives |
|---|---|---|
| Prenatal and nutrition (folate, choline, iron, DHA, protein) | Real, well-supported, and easy to miss (most prenatals have little choline) | Today, as one nutrient ring; detail in Log |
| Symptoms that need a call (bleeding, severe pain, can't keep fluids down; later headaches with vision changes, fewer kicks) | The one place tracking changes what you do | Check-in; Bloom's alerts already flag these |
| What's coming (appointments, scans, milestones) | Booking on time, knowing what each one is | Top of Today, and the calendar |
| Sleep, HRV, temperature | Nice to know. They don't change any decision, and HRV and temp shift in pregnancy in ways that read as worrying when they're normal | Off Today; still in Notes |

So the top row of Oura numbers goes. Days to the next milestone moves into the hero.

## Today, top to bottom

1. **Hero: baby and fruit.** Brings back last time's energy, kept in the dark style. The baby next to this week's fruit, **Week 5 + 2**, "about the size of a sesame seed", and a single line: **"12 days to your first visit window"** (days to the next milestone, tap → calendar). Due date in small type. The 40-week ring becomes a thin progress arc around the picture instead of a big dial.
2. **Alerts**, only when something logged needs a call.
3. **Check-in:** mood faces, symptom chips, and **"Took my prenatal"**. Tapping prenatal adds its nutrients to the day (see Nutrition).
4. **Nutrition ring:** one small ring for the pregnancy nutrients (folate, choline, iron, DHA, protein), filled by the prenatal and any food logged. One line: "Choline is the one to watch today." Fold shows each nutrient. Chip: *Ask what to eat for choline.* No calories, no "over".
5. **This week:** one headline about what's happening (baby, then you). Fold opens the week's detail and today's read. Chip: *Ask about week 5.*
6. **Little things.**
7. **Question of the day + bump photo.**
8. **The duel,** written for pregnancy.

Off Today: the Oura numbers row, Measure (calorie and energy rulers), the timeline note text (into a fold on the week page).

## Nutrition from the prenatal routine

- **Set up once** (Settings → Pregnancy → "Your prenatal routine"): photograph the label(s) or type the product. Claude reads the nutrients; you see them as editable rows and nothing saves until you tap save (CLAUDE.md rule 3). Covers more than one product (for example a prenatal plus DHA plus choline), and morning vs evening if you split them.
- **Tap "Took my prenatal"** on Today: Bloom logs the routine as a food entry (`source: "prenatal"`), so it counts toward the nutrient targets the food engine already has (folate 600 mcg, choline 450 mg, iron 27 mg, DHA 300 mg). Un-tapping removes it. A routine split across the day gets one tap per part.
- **Food on top:** anything logged through Log (voice, photo, tap) adds to the same ring.
- Calories stay off Today. Pregnancy calorie guidance stays in the food day view, as the PRD already decided.

## Pregnancy calendar (replaces the cycle calendar)

- A list-first "what's coming" view, with a month grid above it: the first visit and dating scan, NIPT, NT scan, anatomy scan, glucose test, Tdap, GBS, and visits moving to every 2 weeks, then weekly. The schedule already exists in `shared/pregnancy.ts`. Booked appointments and scans replace the suggested window once added.
- Each item: date or window, one line, and a fold with what it is plus *Ask about the NT scan*. Booked items show the time and place.
- "Book it" nudge when a window is a few weeks out and nothing's booked.
- **Ty sees it,** read-only. Appointments and scans aren't on the private list (weight, food, labs, DEXA, goals, history), so this fits the partner rules. Lab results from a visit stay private.
- No bump photo days, no symptom dots.

## Booked appointments drive the hero and the calendar (added after the mocks)

Today Bloom already stores appointments (date and title) and Ask can add one ("Add appointment", one tap, nothing saves on its own). But the hero's milestone line and the calendar don't read them yet. The plan:

- Appointments gain an optional time, place, and **kind** (which schedule item it is: first visit, NIPT, NT, anatomy...). Ask fills the kind when it offers "Add appointment"; adding one by hand asks "what is it?" with the likely item pre-picked. Without a kind, Bloom matches by name and the window.
- **The booked date wins.** Windows are typical, not rules: a first visit booked at week 7 or 11 simply replaces the week 8–10 window, with no warning.
- The hero line follows it: "22 days to your first-visit window" → once booked, "First visit · Tue Jan 6, 9:30 · 26 days" → on the day, "First visit today at 9:30 · 3 questions ready" → after, the next item.
- On the calendar the window collapses to a solid dot on the booked date, with time and place. Ty sees the same.
- Telling Ask "the first visit moved to the 13th" offers a one-tap change to the existing appointment rather than adding a second one.

## Log (+) page

- **Mic button is broken:** the two decorative rings drawn around it sit on top of it, so a tap lands on a ring and nothing happens (confirmed at iPhone size: the tap lands on a ring, not the button). Fix: put the button above the rings and make the rings ignore taps. Goes in P1.
- In pregnancy the page runs: voice, then the TTC-era labels (meditation, stress, travel, caffeine late...), then Food / Weight / Workout, then a long pregnancy section. Proposed order for P3: voice, then **symptoms, bleeding, cramping, mood, prenatal** (folded to what's logged so far), then food, then labels and the rest (blood pressure, water, medications, notes) under "More".

## Ask: fixes

What's going on in the code:

- The message box sticks 64 px above the bottom, but the floating tab bar is 78 px tall from the bottom. They overlap by about 14 px, so the box sits partly under the tab bar.
- When the keyboard opens on iPhone, the floating tab bar rides up with it and covers the box. Nothing keeps the box above the keyboard.
- The conversation is one long page, so on a long chat the box is a long scroll away.

Fix: Ask becomes a full-height chat screen. Messages scroll inside it, the box is always docked at the bottom, the tab bar hides while you type, and the box follows the keyboard using the phone's visible-area size. The suggested questions sit just above the box. Checked by emulating an iPhone screen size; a real keyboard needs a check on your phone.

## Speed (unchanged from v1)

Open from the copy already on the phone, then refresh quietly. One server trip instead of two, recent history first, code split by page, the font shipped with the app, no slide-up or blur animation on the hero. Goal: on a warm open, the hero is on screen in under a second.

## Phases

| Phase | What | Done when |
|---|---|---|
| **P1. Fixes** | Duel rewritten when the stage changes; Measure and the Oura row off pregnancy Today; Log mic button works | A TTC duel written in the morning is replaced after a positive test (test); Today screenshot |
| **P2. Speed** | As above | Warm open under 1 s to the hero; cold-open numbers before and after |
| **P3. Today and Ask** | Fruit hero with days to the next milestone; new order; folds and Ask chips; Ask chat layout | Today fits the copy budget unopened; screenshots at weeks 5, 14, 30; Ask with the keyboard open at iPhone size |
| **P4. Prenatal nutrition** | Routine setup (photo → review → save), prenatal tap logs nutrients, nutrient ring | Tap and un-tap add and remove the entry (test); the review screen saves nothing until "save" |
| **P5. Pregnancy calendar** | List and month view, booking nudges, partner view; booked appointments replace windows and drive the hero line | Partner route returns appointments and scans but no labs (test); screenshots for both of you |

P1 and P2 don't depend on anything else. P4 needs P3's check-in layout.

## For the PRD

Once you're happy with this, these phases get added to `docs/PRD.md` as a pregnancy section, with these "done when" checks.
