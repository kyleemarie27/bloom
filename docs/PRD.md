# Bloom Health PRD

Dec 3, 2026 · Kylee

## Summary

Bloom grows from a fertility tracker into one personal health app, where every suggestion is checked against a ranked set of goals: get pregnant and carry a healthy pregnancy first, lose about 5 lb safely second, then hold a 135 lb set point. This matters because the goals pull against each other, and today no app sees fertility signals, labs, body composition and food together, so each one gives advice the others would veto. Bloom already stores labs, Oura nights, LH strips, cycles, notes and a pregnancy mode, and its prediction engine already treats everything as evidence with hard rules kept in code. This PRD adds weight, DEXA, food, medical history and a care team, plus a goal engine and a coaching layer on top of that same pattern.

## TLDR

- Build on the Bloom repo (kyleemarie27/style-skill): same stack (React PWA, Vercel functions, Neon Postgres, Claude API), same review-before-save import pattern.
- New core idea: a goal engine. Goals are ranked, each has a mode tied to the cycle, and hard rules live in code so the AI can explain them but never override them.
- Weight loss is gentle by design: a small deficit from period to ovulation only, maintenance from ovulation to test day, and it shuts off on a positive test.
- Seven new modules: weight, DEXA, movement with a calendar that counts only the workouts you mean, food logging (voice, photo, saved combos), targets that recalculate whenever new body data arrives, medical history and care team, and a Noom-style coach that reads your own data.
- Ship in five phases (0 to 4), each with its own Claude Code brief and "done when" checks, so every build is small enough to test before the next one starts.

## What Bloom has today, and what this adds

About half of the data layer already exists, so the work is mostly new tables plus one new engine. Read against the repo as of its last push on Nov 27, 2026.

| Area | In Bloom now | This PRD adds |
|---|---|---|
| Cycle and fertility | Cycle engine, LH strip photo reading (T/C ratio), Clue and Premom import, fertile window, after-loss rules, partner view | Cycle phase becomes an input to the goal engine |
| Oura | Nightly temp deviation, resting HR, HRV; daily sync | Steps, activity and sleep score, used by the coach |
| Labs | lab_results table; PDF, photo, CSV or JSON import with review; trend charts | A lab catalog (what each test is, why it matters per goal), a "labs you have vs. could ask about" view |
| Weight | Only inside pregnancy logs (day_logs.preg) | Daily weigh-ins, trend line, rate of change, goal band |
| Body composition | None | DEXA scans (BodySpec PDF import), body fat %, lean mass, visceral fat, bone density |
| Food | None | Voice, photo and saved-combo logging; nutrients that matter for fertility |
| Medical history | Free-text notes and evidence only | Conditions, meds, supplements, procedures, family history, allergies |
| Care team | Pregnancy appointments and doctor questions | Contacts (OB, PCP, Materna, dietitian), visits, documents, follow-ups |
| AI | Daily line, Ask, memories, evidence-based prediction | Goal-aware coach: daily lesson, weekly check-in, food feedback |
| Login and security | Two logins, sessions, CSP, rate limits | No change; the partner view never sees weight, food, workouts or DEXA (labs and care information are shared with Ty) |

## Goals and the goal engine

Goals are ranked, and a higher goal can always pause a lower one, never the reverse. The engine decides each day which mode each goal is in, and every screen and every AI prompt reads that decision instead of working it out again.

### Current ranking (editable in Settings → Goals)

1. **Conceive and carry a healthy pregnancy.** Never paused.
2. **Lose about 5 lb, gently.** Target 135 lb. Paused whenever goal 1 needs it.
3. **Hold 135 lb as a set point.** Takes over once goal 2 is met, with a band of 133 to 137 lb before anything nudges.
4. **Longevity and body composition** (from earlier notes: about 22% body fat). Informs advice, never sets a calorie target on its own.

### Daily mode, by where you are in the cycle

| Phase (from Bloom's cycle engine) | Weight goal mode | Food guidance leans toward |
|---|---|---|
| Period to ovulation | Small deficit allowed | Protein, iron (replacing period losses), fiber |
| Fertile window | Maintenance | Steady eating, no new restrictions |
| Ovulation to test day | Maintenance | Folate, choline, no alcohol (from your wait list) |
| First cycle after a loss | Maintenance (default; see open questions) | Recovery, iron |
| Positive test | Weight loss off; pregnancy weight-gain guidance on | Prenatal nutrition (Bloom's library already has this) |

Why maintenance after ovulation: the weight goal is small and has time; a possible early pregnancy does not. This is a conservative default, not a medical rule.

### How the engine works (for the build)

- A pure function in `shared/goals.ts`: `goalState(settings, cycleModel, pregnancy, today)` returns each goal's mode, the active limits (deficit size, calorie and protein floors) and a one-line reason.
- Same split as `predict.ts`: code owns the hard rules, Claude writes the words. A prompt can explain a limit but the server clamps any number the AI returns to the limits.
- Every coach message and food suggestion carries tags for the goals it serves and any it works against, so a tradeoff is always stated, never hidden.

## Guardrails

These live in code and tests, not in prompts, so no AI answer can talk past them.

- **Rate cap.** Planned loss is at most 0.5 lb a week, averaged over 14 days of weigh-ins. Faster than that, the coach eases off instead of praising it.
- **Floors.** Computed from your own data and never crossed, in any mode. The numbers are in the table below.
- **Hard stops.** A positive test, a new pregnancy, or a loss turns weight loss off at once. It comes back only when you turn it on.
- **Trend, not the daily number.** Today's weight shows next to a 7-day moving average; the coach only ever talks about the average. Cycle water swings are explained, not judged.
- **No diagnosis.** Labs and DEXA are read as "typical", "good to know" or "worth asking about", the same wording Bloom already uses for scans.
- **Nothing saves without a tap.** Every AI read of a photo, a PDF or a dictated meal is shown for review first, as imports work today.
- **Partner view: care shared, body private.** Ty sees and can act on doctor and care information (appointments, questions, scans, labs, medical history, care team, visit packets) so he can make calls and schedule. Weight, food, workouts, DEXA, goals and tags are never shown to the partner login, and his chats never see them. (Changed Dec 2026 at Kylee's request: labs and history used to be private.) Weight logged as a pregnancy vital (the number the doctor tracks at visits) is care information too, so Ty sees it in the visit summary; her weight trend and the body screens stay private.

**Default floors and limits.** Hard-coded defaults, recalculated from each new DEXA and weigh-in. Editable in Settings, but the app warns before you lower one.

| Limit | Rule | Example |
|---|---|---|
| Calorie floor | Food minus workout burn never below 35 kcal per kg of lean mass; maintenance days aim for 45 | 47 kg lean mass: floor about 1,650 kcal plus that day's workouts |
| Daily deficit | At most 250 kcal, and only from period to ovulation | Maintenance from ovulation to test day |
| Rate of loss | At most 0.5 lb a week on the 14-day trend | Faster than that, targets ease up |
| Protein | At least 1.4 g per kg of goal weight, target 1.6 | 135 lb: at least 86 g, target 98 g |
| Fat | At least 25% of calories | 1,900 kcal: at least 53 g |
| No DEXA yet | Lean mass estimated from weight at 20% body fat (errs toward a higher floor) | Swapped for real numbers once a scan is loaded |

**Why the calorie floor uses lean mass:** in a controlled study, LH pulses (which drive ovulation) were disrupted when energy available after exercise fell below about 30 kcal per kg of lean mass (Loucks and Thuma, 2003). The floor of 35 keeps a margin above that line, and 45 is the level usually treated as adequate. These are conservative defaults from published research, not personal medical advice.

**Expected pace.** A 250 kcal deficit on roughly 12 days a cycle comes to about 3,000 kcal, a little under 1 lb a month. So 5 lb takes about 5 to 6 months. That is slow on purpose: progress keeps moving, and nothing about it competes with conceiving. If a positive test comes first, weight loss simply stops.

## Data model additions

Eleven new tables in `api/_lib/schema.ts`, added with `CREATE TABLE IF NOT EXISTS` like the rest, so the database upgrades itself on the next deploy. Every row carries `source` and, where it came from a file, `batch_id`, so imports stay undoable.

| Table | Key fields | Notes |
|---|---|---|
| goals | id, rank, kind (conceive, lose, maintain, body_comp), target, band, active, started, ended | One row per goal; rank is the priority order |
| weights | date, taken_at, lb, source (manual, scale, import) | Several a day allowed; the trend uses the first morning reading |
| body_scans | date, provider, body_fat_pct, lean_lb, fat_lb, visceral_fat, bone_density_z, regions JSONB, pdf | One row per DEXA; region detail kept as JSON |
| foods | id, name, serving, kcal, protein_g, carbs_g, fat_g, fiber_g, micros JSONB, source | Your own food library, grows as you log |
| meals | id, date, slot (breakfast, lunch, dinner, snack), items JSONB, kcal, protein_g, photo, transcript, confidence | items = food id or free text, plus amount |
| combos | id, name, items JSONB, slot, uses | Saved combinations like "usual breakfast" |
| lab_catalog | test, aliases, category, unit, why_by_goal JSONB, typical_cadence | Seeded from a file; maps messy lab names to one test |
| medical | id, kind (condition, med, supplement, procedure, allergy, family), name, detail, start, end, active | One list for history; supplements move here from notes |
| care_contacts | id, name, role, practice, phone, email, portal_url, notes | Plus care_visits (date, contact_id, reason, summary, follow_up) and documents (date, kind, file, linked_to) |

Oura grows by three columns on `wearable_days`: steps, active_kcal, sleep_score.

Three more tables for movement and targets: `workouts` (date, type, minutes, kcal, source, external_id, counts_toward_goal), `activity_goals` (type, per_week, min_minutes, active) and `targets` (date, kcal, protein_g, burn_estimate, mode, reason, inputs JSONB), kept as history so you can see how your targets moved.

## Modules and requirements

Eight modules, each with what it must do. Phase numbers match the build plan below.

### M1. Weight (phase 1)

- Log in two taps from Today: number pad, morning by default, past dates allowed.
- Insights → Weight: daily dots, 7-day average line, goal band shaded, cycle phases as a light background so water swings read as cycle, not fat.
- Weekly rate from the 14-day trend, shown as "about 0.3 lb a week".
- No smart scale: weigh-ins are typed in. Optionally import an Apple Health export of body mass through the existing import wizard.

### M2. DEXA (phase 1)

- Add a scan from a BodySpec PDF: AI transcribes it into rows, you review, then save (same flow as labs).
- Scan history: body fat %, lean mass, fat mass, visceral fat, bone density, with change since the last scan.
- Lean mass sets the default protein target (shown with its math, editable).
- Reminder for the next scan at a cadence you set (default every 3 months, paused during pregnancy).

### M3. Food logging (phase 2)

- **Say it:** a mic button uses the phone's dictation; you say "two eggs, sourdough toast with butter, half an avocado" and Claude turns it into items with amounts.
- **Snap it:** a photo goes to Claude for items and portion estimates, each with a confidence; anything low-confidence asks one question ("about how many tablespoons of olive oil?").
- **Tap it:** saved combos and your 10 most-logged foods sit on top; one tap logs a whole combo.
- Every entry shows for review and edit before it saves, and the parsed items join your food library so repeats get faster.
- Calories and macros sit at the top of the day: calories eaten against today's target, and protein, carbs and fat in grams against theirs. Below that, a short list of nutrients that matter for goal 1 (folate, choline, iron, omega-3, fiber), plus caffeine and alcohol.
- No red numbers and no "over budget". Feedback is one line from the coach, tied to the day's mode.

### M3b. Log everything in one place (added Dec 5, 2026)

Asked for after Phase 2: food belongs in Log, tags through the day, meditation tracked like workouts, a voice log for the whole day, and WHOOP-style patterns.

- **One Log screen** (the Log tab, `#/day/<date>`): the day story, tags, food, then the cycle (or pregnancy) fields and LH tests. The food day view stays at `#/food/<date>` for targets and nutrients.
- **Tags:** one tap each, her most-used first, with her own tags too. Some carry an amount (drinks, minutes, mg) with +/−. Built in: alcohol, caffeine late, late meal, sauna, sun outside, screens late, travel, sick, nap, stress, meditation, journaling, therapy, social, magnesium, Beam, melatonin. Stored in `tags` with `source` and `batch_id`.
- **Meditation tracked on its own:** Oura meditation, breathing and relaxation sessions (needs Oura's "session" permission, so one reconnect) and Apple Health mindful minutes (through the same Shortcut as workouts) become Meditation tags. The same session from both is stored once.
- **Tell Bloom about your day:** talk (the phone's speech-to-text) or type; Claude sorts it into meals (with nutrition), tags, workouts, and mood, symptoms, flow, mucus and a note. Everything shows as editable rows; nothing saves before "Save all". It saves as one batch (undo in Settings → Import). Day fields are added to what's logged, never replacing it. It never records a pregnancy test (that stays a tap).
- **Patterns** (Insights): for each tag, food, workout and pair of tags, days with it vs days without, on the next night's sleep score, HRV and resting heart rate and the next morning's weight vs trend. Each value is first compared with her average for that cycle phase. Shows only with 4+ days with, 6+ without, a difference of at least 2 standard errors and a noticeable size (3 sleep points, 3 ms, 1.5 bpm, 0.4 lb). A tag mostly on the same days as a stronger one says so. Weight is left out in pregnancy. Code computes and words every pattern; no AI.

### M4. Labs, expanded (phase 3)

- Seed lab_catalog with the panels in your health coach files and the ones commonly discussed for fertility and metabolic health: thyroid (TSH, free T4, TPO antibodies), iron (ferritin, iron panel), vitamin D, B12, folate, A1c and fasting glucose and insulin, lipids, CBC, CMP, hs-CRP, and cycle hormones (AMH, mid-luteal progesterone, prolactin).
- **Labs you have:** latest value, trend, date, flag, and why it matters for each active goal.
- **Labs you could ask about:** catalog tests with no result, or older than their typical cadence, written as questions for your doctor, never as orders.
- One-time import of the existing Biomarker_Tracking.xlsx and the 2019 to 2026 health timeline from your outputs folder.

### M5. Medical history and care team (phase 3)

- One list for conditions, medications, supplements (prenatal, omega-3 and the rest), procedures, allergies and family history, each with dates and on/off.
- Care team: add any contact with role, practice, phone, email, portal link. Tap to call or email.
- Visits: date, who, why, a summary, follow-ups that land in Bloom's existing appointments and doctor questions.
- Visit packet: extends the current printable visit summary with recent labs, weight trend, last DEXA, meds and open questions, shaped for the contact's role.

### M6. Coach (phase 4)

- **Today card:** one line on today's mode and one thing to do, written from your data ("Window opens Thursday, so this week is maintenance. Aim for 110 g protein; you hit it 4 of the last 7 days.").
- **Daily lesson:** a 2-minute read, Noom style, picked for your goals and phase from a lesson bank, personalized by Claude with your numbers. Topics rotate: hunger and the luteal phase, protein and lean mass, sleep and appetite, what your labs mean, set points.
- **Weekly check-in:** Sunday summary of weight trend, food patterns, sleep and cycle, with one adjustment for the week ahead.
- **Ask knows everything:** Bloom's Ask gets weight, food, DEXA, labs, history and the goal state in its context, with one-tap "log this meal" and "save to history" actions like it has today.

### M7. Movement and the activity calendar (phase 1)

Goals count the workouts you mean, not every walk.

- Weekly movement goals in Settings, one per type, set to strength 2 to 3x, yoga 1x, and one cardio session or outdoor hike a week. A session counts when it's logged in Oura (or quick-logged in Bloom) as strength, yoga, cardio or a hike, with no minimum length.
- Walks still matter, just differently. They add to the calories you burned, but they never tick off a workout goal.
- **Calendar view:** a month grid with a colored dot per workout type, and a ring per week showing how many goals you hit. Tap a day to see its sessions. Cycle phase shows as a light band, the same as the weight chart.
- **Where workouts come from:** quick log on Today (type, minutes, one tap), Oura's workout and session data pulled on the existing daily sync, and Apple Health through an export app or an iPhone Shortcut that posts to Bloom (if Ladder writes your strength sessions to Apple Health, they come in this way). The same session from two sources is merged, not counted twice.
- **Mode-aware:** after ovulation and in pregnancy, Bloom's wait list rules apply (no hot yoga or sauna), and the coach suggests swaps rather than skipping a goal.

### M8. Targets that update themselves (phase 2)

Your calorie and macro targets (protein, carbs, fat) recalculate in the background every time new body data arrives, so you never have to redo the math.

- **What triggers a recalculation:** a new weigh-in, a new DEXA, a logged or synced workout, the nightly Oura sync, a change in goal mode (for example, the fertile window opening).
- **How the number is built:** resting burn from your DEXA lean mass (the Katch-McArdle formula), plus activity burn from Oura's daily calorie data and your logged workouts (counted at a discount, since wearables tend to overestimate), plus or minus today's mode (small deficit, maintenance, or pregnancy).
- **It learns from you:** after 2 to 3 weeks of weigh-ins and food logs, Bloom compares what you ate with how your 7-day average weight actually moved, and corrects its estimate of your burn. This catches errors in both the formula and the food estimates.
- **Live through the day:** today's target follows today's movement. Bloom counts what Oura says you've burned so far plus a typical amount for the hours left (7 am to 10 pm), and raises today's number by the difference from a typical day (counted at 75%; at most 1,200 up). While the day is live it never goes down: a quiet day stays at a typical day and a raise holds until midnight, because Oura's count runs hours behind (changed Dec 10, 2026, after the need was seen falling through the day). Only a deleted workout takes a raise back. The app pulls from Oura and refreshes every hour while it's open, and when you come back to it.
- **Steady underneath:** the burn estimate for a typical day moves at most 100 kcal a week, and the floors and the 0.5 lb a week cap from Guardrails always win.
- **Pregnancy is a gain mode:** no deficit, ever. Bloom compares weight gain with the typical range for that week and nudges food up or down by 150 kcal, never below what you burn (see Decided).
- **Every change explains itself:** each new target is saved with its reason, and Today says so when it moves ("Target is now 1,900, up 50, because your new DEXA shows more lean mass").
- **Protein follows lean mass:** a new DEXA resets the protein target from your new lean mass.

**Where AI comes in:** once a week, and whenever a big change lands (a new DEXA, a new goal mode, a new lab result), Claude reads your weight trend, DEXA, labs, cycle phase, workouts and food logs against your goals, and proposes calorie and macro targets with its reasoning in plain words. The code then checks the proposal against the guardrails. Small moves inside the limits apply on their own; anything bigger shows on Today for you to accept with one tap.

## Phased build plan

Five phases, each shipped and used for a few days before the next starts. Each phase is done only when every check below passes and `npm test` is green.

### Phase 0. Groundwork

Goals table, `shared/goals.ts`, Settings → Goals, and a CLAUDE.md for the repo.

- [x] Settings shows the four goals in rank order and saves changes.
- [x] `goalState()` returns the right mode for every row of the phase table above, covered by unit tests, including after-loss and positive-test cases.
- [x] Today shows a one-line goal mode ("This week: maintenance").

### Phase 1. Weight, DEXA and movement

- [x] Weight logs in two taps and shows on Insights with the 7-day average and goal band.
- [x] A BodySpec PDF imports into a reviewed body_scans row; history shows change since the last scan.
- [x] Weekly rate is computed from the trend and tested against known series.
- [x] Partner login cannot load any weight or DEXA route (test returns 403).
- [x] Workouts come in from quick log and Oura; a session seen twice is stored once (test).
- [x] Walks add to activity burn but never count toward a workout goal (test).
- [x] The calendar shows a dot per workout type and a weekly ring for goals hit.

### Phase 2. Food logging

- [x] Dictation, photo and combo logging each produce a reviewable meal; nothing saves without a tap.
- [x] Saved combos log in one tap; top 10 foods show first.
- [x] Day view shows calories against the mode's range, protein against target, and the goal-1 nutrient list.
- [x] Any suggestion below the calorie or protein floor is clamped server-side (unit test).
- [x] `BLOOM_FAKE_AI=1` returns canned parses so the screens work without a key.
- [x] A new weigh-in, DEXA or workout recalculates targets within a minute, with the reason saved.
- [x] Targets never move more than 100 kcal in a week and never go below the floors (tests with extreme inputs).
- [x] After 3 weeks of sample data, the learned burn estimate converges on the true value in a simulated test.

### Phase 2b. Log everything

- [x] Food, tags and the day story are on the Log screen.
- [x] A tag logs in one tap; amounts go up and down; her own tags work and come back first once used (tests).
- [x] Oura sessions and Apple Health mindful minutes arrive as Meditation tags, and the same session from both is stored once (tests).
- [x] A spoken or typed day becomes reviewable meals, tags, workouts and day fields; nothing saves without a tap; it saves as one undoable batch and never erases what's logged (tests).
- [x] Patterns find a real effect, show nothing for no effect, and don't blame a tag for what the cycle does (simulated tests).
- [x] The partner gets 403 on tags and the day story, and no tags in the shared data (test).

### Phase 3. Labs, history, care team

- [ ] Lab names from your existing files map to catalog tests (fixture test with real names from your reports).
- [ ] "Labs you have" and "Labs you could ask about" both render from data, not hard-coded lists.
- [ ] Biomarker spreadsheet and health timeline import with review and can be undone.
- [ ] Care contacts, visits and documents work; follow-ups land in appointments; the visit packet prints.
  - [x] Care contacts (first part, Dec 2026): `care_contacts` table, `/api/care` (rewritten to `/api/settings?care=1`), shared with Ty, who can add, change and remove contacts (test in `tests/privacy.test.ts`). Tap to call, email or open the portal; phone and link cleaning in `shared/care.ts` (tests in `tests/care.test.ts`). Screenshot `178-care-team.png`.
  - [x] Calls to make: every non-optional visit or test window that's open or opens within 21 days and isn't booked, with the front desk's (else the OB's) number. On the Doctor page and on both Todays; "Booked it" opens that booking on What's coming, and booking clears the call. Screenshots `177-calls-to-make.png`, `179-ty-calls-today.png`, `180-booked-it.png`.
  - [ ] Visits, documents, follow-ups into appointments, and the printable visit packet.

### Phase 4. Coach

- [ ] Today card, daily lesson and Sunday check-in are written from real data and cached once a day.
- [ ] Ask's context includes goal state, weight trend, recent meals, latest DEXA, labs and history.
- [ ] Every coach output names the goals it serves; any number it states is within the limits from `goalState()` (test with a prompt that pushes for a bigger deficit).

## Handoff to Claude Code

Give Claude Code one phase at a time, in the Bloom repo, with this doc exported to Markdown and saved as `docs/PRD.md`.

1. Export this doc as Markdown and commit it to the repo as `docs/PRD.md`.
2. Start Phase 0 with the prompt below. It writes CLAUDE.md first, so every later session starts with the same rules.
3. After each phase: deploy, use it for a few days, then paste what felt off into the next phase's prompt.

### Phase 0 prompt

```
Read docs/PRD.md and the README. We're extending Bloom, not starting over.

First, write CLAUDE.md at the repo root with: the stack, the folder map,
the rule that hard health limits live in shared/ code with unit tests and
AI output is always clamped to them, the review-before-save rule for every
AI read, the partner-view privacy rule, and "run npm test and npm run
typecheck before saying a phase is done".

Then build Phase 0 from the PRD: the goals table, shared/goals.ts with
goalState(), Settings > Goals, and the one-line goal mode on Today.
Write the tests first from the phase table in the PRD.

Stop when every Phase 0 check in the PRD passes. Show me screenshots of
Settings > Goals and Today, and list anything in the PRD you think is
wrong or unclear before starting Phase 1.
```

### Prompt for each later phase

```
Read CLAUDE.md and docs/PRD.md. Build Phase N only. Write the tests for
its "done when" checks first, then the feature. Reuse the existing
import/review flow and the Claude helpers in api/_lib/claude.ts.
Stop when every Phase N check passes and show me screenshots.
Feedback from using Phase N-1: <paste notes here>
```

## Pregnancy experience (added Dec 11, 2026)

Planned after the positive test; full plan and mocks in `outputs/pregnancy-plan.md` and `outputs/mocks/`.

### Phase P1. Fixes

- [x] The duel stores the stage it was written for; a day written while trying is rewritten after a positive test if neither of you has played (`needsRewrite`, unit-tested). Its hand-written backup questions follow the stage.
- [x] Pregnancy Today no longer shows the food rulers or the Oura row (food stays in Log, nights in Notes).
- [x] Log's mic button takes the tap (the rings around it no longer cover it).

### Phase P2. Speed

- [x] Opening draws from the copy saved on the phone, then refreshes; the login check and the data load run together. The copy is the login's own (filtered) data, in IndexedDB, cleared on logout or a refused login.
- [x] Pages other than Today load when first opened (main bundle 926 KB → 503 KB).
- [x] Jost ships with the app and is cached offline; no Google Fonts request.
- [x] No slide-up on open; the ring's glow is a gradient, not a blur filter.
- [x] Measured locally at phone speed with 700 ms added per server call: a normal open goes from about 1.9 s to about 0.2–0.3 s until the hero shows; a first open with nothing cached from about 2.5 s to 1.6–2.0 s.
- [ ] Not done: sending recent history first. The cycle model reads the whole history, so this needs its own change; with the saved copy it matters only for the first open.

### P3. Today and Ask (Dec 11, 2026)

- [x] Hero: baby ≈ this week's fruit inside a thin 40-week arc, "N weeks + D days", "About the size of …", due date and trimester in small type. One line for the next thing (`nextUp` in `shared/nextup.ts`, unit-tested): a booked appointment wins over its typical window, whatever week it's booked for; on the day it says today; an open, unbooked window says "book it"; otherwise the next milestone. Ty sees the same hero.
- [x] Today order: hero, alerts, check-in (mood, four symptoms + "more", prenatal row), Nourish, This week, scans, little things, question and bump photo, the duel. "For you today" and the separate read card are gone.
- [x] Nourish: five rings (folate, choline, iron, DHA, protein) filled from today's food (`nourish` in `shared/food.ts`, unit-tested), one line naming the one to watch, an Ask chip. No calories, nothing "over". The prenatal fills it once P4 logs it as food.
- [x] This week: the headline, with baby and you lines in a fold; today's read as one row; two Ask chips (one follows a symptom she logged).
- [x] Copy budget: unopened, Today below the hero is about 80 words before the question card (little things lose their "why" lines; the partner's week card shows two items).
- [x] The read opens at `#/read/N` with Today lit, not Weeks.
- [x] Ask: one docked box with a round send button and the suggestions just above it; the tab bar hides while typing; the box sits on the keyboard using the visible-viewport height (checked with a simulated iPhone keyboard; a real keyboard still needs a check on the phone).
- [x] Tomorrow's read is written in the background once today's loads, so the morning open finds it cached.
- [x] The Log (+) page reorder for pregnancy moved to P4 and is done there.
- [ ] Not done: pre-writing tomorrow's little things and duel. Both use the day's check-in, so writing them a day early would miss it.

Screenshots: `outputs/screenshots/154`–`160`.

### Ask, after using it (Dec 11, 2026)

- [x] No suggested questions in Ask. On a phone the screen is exactly the visible area (`--vvh`/`--vvtop` from the visual viewport): the thread scrolls inside it and always ends right above the box, with or without the keyboard. Screenshots 161–162.

### P4. Prenatal nutrition (started Dec 11, 2026)

- [x] "Your prenatal": snap the Supplement Facts label or type the product, one row per product with folate (mcg DFE), choline, iron and DHA per daily serving; nothing saves until "Save my prenatal" (review shown, routine not stored before save: checked end to end). From Today's check-in or Settings → Pregnancy.
- [x] Saved as a private combo ("Prenatal routine"). The label read (`source: "supplement"`) is refused to the partner (test).
- [x] Tap "Took my prenatal" logs the routine as the day's food entry (`source: "prenatal"`); un-tap removes it (`prenatalChange`, unit-tested; checked end to end). Editing the routine after the tap redoes today's entry. Nourish fills from it.
- [x] Log (+) page in pregnancy: voice, then "How you are" (symptoms, bleeding, cramping, warning signs, mood, prenatal), then the record (food). Vitals, water, meds and notes fold under "More" (open when filled); labels and habits fold at the bottom (open when one is logged). The Log prenatal chip adds and removes the food entry like Today's (checked end to end). Screenshot 167.
- [x] A routine split across the day: each product in "Your prenatal" is marked Morning or Evening. A split routine shows two taps on Today and the + page; the morning part logs at breakfast, the evening part at dinner, and each un-tap removes only its own (`prenatalChange` with a part, tests in `tests/food.test.ts`). Screenshots `172-prenatal-morning-evening.png`, `173-prenatal-two-taps.png`.

Screenshots 163–165.

### P5. Pregnancy calendar (Dec 11, 2026)

- [x] Weeks opens on "What's coming" (`#/weeks`; the week grid is `#/weeks/all`): a 40-week track, then a list (`whatsComing` in `shared/nextup.ts`, unit-tested) of booked appointments, typical windows and milestones in date order, with only the next one open. Each opens to what it is, "Book it" (the primary button within four weeks of an unbooked window) or Change/Remove, and an Ask chip. Earlier items fold away. "+ Add an appointment" for anything else.
- [x] Appointments keep time, place and kind (`cleanAppointment`, unit-tested; they were dropped on save before). A booked appointment replaces its window, whatever week, and the hero line follows it ("26 days to your first visit · Wed, Jan 6, 9:30am"; checked end to end).
- [x] Due date set by hand from ovulation, the last period, or the doctor's date (Settings → Pregnancy, also one tap from the hero's "Due" line). Ovulation + 38 weeks for an irregular cycle; `datePregnancy` in `shared/pregnancy.ts`, tested, refuses dates that don't fit the positive test. Main account only. Screenshot `185-due-from-ovulation.png`.
- [x] Ty sees the same list and hero and can book too. The partner gets appointments and scans (test in `tests/privacy.test.ts`); since Dec 2026 labs too.
- [x] Telling Ask a saved appointment moved offers "Move first visit to Jan 13" and moves it rather than adding a second (`upsertAppointment`, unit-tested). Ask can pass a time and place.

Screenshots 168–171.

### P6. Today as a check-in (Dec 13, 2026)

- [x] The hero is about a quarter of the screen (week, size, next appointment, due date); the check-in starts above the fold. Split prenatal taps sit side by side.
- [x] Habits row on the check-in: her six most-used labels from the last 30 days (`topTags` in `shared/tags.ts`, tested), one tap to log.
- [x] Energy card (main account only): calories against the range, protein, daily burn and the trimester's extra (none in the first), the gain line, Log food and Log weight.
- [x] The calorie range appears after one weigh-in: targets use `workingWeight` (the 3-morning average, else a weigh-in from the last 21 days; `shared/body.ts`, tested).
- [x] "This week" removed. The daily read row stays and opens its own page (`#/read`) with the text already loaded, no jump; a placeholder of the same shape while it's written.
- [x] "One thing today" replaces Little things: one tip tied to today's check-in, rewritten when the check-in changes, with "Another idea".
- [x] Log page: the food record is first.

Screenshots 186–189.

### P7. A daily read worth opening (Dec 24, 2026)

- [x] About 100 words with "Go deeper", in place of the 450–600 word article. No opener, takeaways, sign-off or teaser.
- [x] Remembers what it has said: the last 90 reads and 30 older articles go to the writer, and a repeated fact is sent back once for a rewrite (`draftProblems` in `shared/dailyRead.ts`, tested).
- [x] Changing formats (your data, one study, myth or real, tonight's plate, around the world, coming up, tiny experiment and its 3-day check-in). Code picks up to three on offer, never one from the last 3 days; the writer sketches ideas, drops the familiar ones and writes the best.
- [x] Her numbers are computed in code (`dataNotes`): caffeine, caffeine against sleep, nutrients, repeated foods, movement. Never temperature, heart rate, breathing, HRV or weight.
- [x] Her read is hers. The partner gets a separate one, written for the partner, without her body data or what she told Ask (tested).
- [x] "One thing today" remembers 45 days of tips instead of 10.
- [ ] "More like this" / "Knew that", and staying quiet when there's nothing new.

Screenshots 210–211.

- [x] Ask reads Oura's overnight breathing rate (Dec 28, 2026): last night and the last 14 days in its snapshot, any date or monthly average through its look-ups. The first sync after this reads 3 years of history once. Main account only.

Open: the protein target (103 g) comes from the general goal formula; pregnancy guidance is about 71 g or more. Worth confirming which she wants shown.


## Non-goals and open questions

### Not in scope

- A native iOS app. Mobile web, installed to the home screen, is enough.
- A full nutrition database or barcode scanning. Claude estimates, your library learns, you correct.
- Exercise programming. Your strength app stays; Bloom only reads activity from Oura.
- Live links to patient portals or labs. Results come in as files.
- Anyone but you and your partner using it.

### Open questions

- [x] Floors are set from research defaults (see Guardrails). Until a DEXA is loaded, lean mass is estimated on the cautious side.
- [x] Smart scale: none for now. Weight is logged by hand (plus an Apple Health body-mass import if that turns out to be easy); revisit if a scale is added.
- [x] Food photos are read and then dropped, never stored (Phase 2 default). Revisit if you want a photo diary.
- [x] Repo name: rename to bloom. Kylee does the rename on GitHub after PR #42 merges (this session's access is tied to the old name); check the next Vercel deploy still runs.
- [x] Movement goals are set (strength 2 to 3x, yoga 1x, cardio or a hike 1x a week). Any session logged in Oura as one of those types counts, with no minimum.
- [x] Movement in pregnancy: about 150 minutes a week of moderate movement, every session counting (walks included), with strength 2x and yoga 1x as gentle extras (`pregMovement` in `shared/workouts.ts`, tests in `tests/pregmovement.test.ts`). The Move card on pregnancy Today shows it, adds "What exercise is right for me now?" to her doctor questions in one tap, and from week 20 notes to skip long stretches flat on her back. Hers only. Screenshot `175-move-card.png`.
- [x] Apple Health route: Ladder writes to Apple Health. A daily iPhone Shortcut automation posts workouts to `/api/body/health-import` with an import key made in Settings → Apple Health (stored hashed; it can only add workouts). Health Auto Export's JSON is accepted too. Setup guide: `outputs/apple-health-shortcut.md`. The same session from Oura and Apple Health merges by start time (within 30 minutes); the first device to report it keeps its numbers.

### Decided

- **First cycle after a loss** (Dec 4, 2026): maintenance for the whole cycle, until the next period. It's the conservative choice and costs at most one cycle of slow progress. Revisit with her doctor if wanted.
- **Longevity target** (Dec 4, 2026): keep about 22% body fat. It sits at the lower end of the healthy range for women and is compatible with conceiving as long as it's reached by building lean mass, not by eating less; the engine already never lets goal 4 set a calorie target. Settings won't accept a target below 18%.
- **Set point** (Dec 4, 2026): 135 lb, band 133 to 137 lb (replaces the earlier 130 lb note).
- **Smart scale**: none; weight is entered by hand.
- **Oura workouts** (Phase 1): need Oura's "workout" permission, so Oura has to be reconnected once (Settings → Oura shows a button). Oura "sessions" (meditation, breathing, naps) aren't workouts and aren't imported.
- **Weight-loss goal met** (Phase 1): when the 7-day average reaches the target, the goal is marked ended, so a later water swing doesn't restart weight loss.
- **Lean mass for the floors** (Phase 1): fat-free mass from the DEXA (lean tissue plus bone), the measure the energy-availability research uses.
- **Smoothing vs modes** (Phase 2): the 100 kcal a week limit applies to the burn estimate (formula, learned burn and weekly review). Mode changes apply the same day in full: a deficit day starting or ending moves the target by up to 250, and pregnancy adds its trimester extra, because those come from goal 1. Floors also win over smoothing (a new DEXA can raise the floor at once). Several recomputes in one day are held to that day's first estimate, so they can't add up.
- **Maintenance "aims for 45 kcal per kg of lean mass"** (Phase 2): shown as context, not enforced. With the sample DEXA used in testing (46.4 kg fat-free) that's about 2,090 plus workouts, above the burn the sample logs implied (about 1,830 to 1,940), so enforcing it would add weight on every maintenance day. Check it against your real numbers once your DEXA and a few weeks of logs are in. The hard floor stays 35 kcal per kg. Needs your call (or your doctor's) if you want 45 enforced.
- **The floor caps the deficit** (Phase 2): with lean mass around 46 kg the floor (35 × 46.4 = about 1,620, plus the day's workouts) sits close to maintenance on quiet days, so a deficit day can come out smaller than 250. That makes progress slower than the 5 to 6 months in Expected pace.
- **Protein follows lean mass** (Phase 2): the target is the larger of 1.6 g per kg of goal weight and 2.0 g per kg of DEXA lean mass (about 103 g at 135 lb and 46 kg lean). The floor stays 1.4 g per kg of goal weight.
- **Activity in the target** (Phase 2): Oura's active calories, averaged over 14 days and counted at 75%. Without Oura data: 250 kcal for daily life plus logged workouts. A day's own workouts raise that day's floor.
- **Learned burn** (Phase 2): mean intake on fully logged days (1,000 kcal or more) minus the weight trend × 3,500 kcal per lb, over the last 28 days. Needs 14 logged days and 8 weigh-ins over 14 days; counted at 50% at 14 days, rising to 100% at 28; the correction is capped at ±500. Luteal water weight can bias it a little within a cycle.
- **Weekly review** (Phase 2): runs weekly, after a new DEXA, or when the mode changes. Claude's numbers are clamped (calories within 200 of the code's target and never below the floor or the deficit limit; protein never below its floor; fat at least 25%). Up to 100 kcal and 10 g protein applies on its own; more waits on Today for one tap. An accepted review nudges the burn estimate by at most ±200 in total.
- **Pregnancy calories** (Phase 2): no extra in the first trimester, +340 in the second, +450 in the third.
- **Live day** (Phase 2 follow-up, Dec 5, 2026): asked for "super dynamic" targets. Today's movement now moves today's target the same day; only the steady burn estimate under it stays smoothed. Without Oura data for today it assumes a typical day. Vercel's free plan only runs one scheduled job a day, so the hourly refresh happens while Bloom is open; the Apple Health Shortcut can run at several times a day for fresher workouts.
- **The deficit while trying** (Dec 5, 2026): the "lowest healthy deficit" is 250 kcal, only from the start of the period until the fertile window opens, never below 35 kcal per kg of lean mass plus workouts, and never more than 0.5 lb a week. Fertile window to the next period, after a positive test, and the first cycle after a loss are maintenance.
- **Pregnancy weight gain** (Dec 5, 2026): ranges from the Institute of Medicine (2009) by pre-pregnancy BMI: 28–40 lb under 18.5, 25–35 lb at 18.5–24.9, 15–25 lb at 25–29.9, 11–20 lb at 30 or more; 1.1–4.4 lb in the first trimester. Pre-pregnancy weight is the average of weigh-ins in the 30 days before the positive test. Under the range adds 150 kcal (from week 10, since early dips with nausea are common); over the range trims 150 off the pregnancy extra, never below burn. More than 3 lb outside the range adds "worth mentioning at your next appointment". The learned burn is off in pregnancy (weight gain isn't only stored energy), and a weekly-review proposal can only add calories. Needs her height (Settings → Goals); until then the 18.5–24.9 range is used. Twins have different ranges; not handled yet.
- **Nutrients** (Phase 2): typical daily amounts are folate 400 mcg (600 pregnant), choline 425 mg (450), iron 18 mg (27), EPA + DHA 250 mg (300), fiber 25 g (28), caffeine up to 200 mg, alcohol none from ovulation to test day when "No alcohol" is on the wait list (up to one drink before ovulation otherwise). The "one drink" allowance wasn't in the PRD.

