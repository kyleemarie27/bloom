# Bloom for pregnancy: plan

Dec 11, 2026 · written the day of the positive test, before any build.

## What's wrong today, and why

| What you saw | Cause in the code |
|---|---|
| Opening is slow, ring appears late | Two network trips in a row before anything draws: `/api/auth` status, then `/api/logs` + settings + goals together. Each can hit a cold serverless function, a sleeping Neon database (it wakes in ~0.5–2 s) and the schema SQL that runs on every cold start. `/api/logs` sends your whole history every time. Until all of it is back you only see a spinner. |
| | The app is one 926 KB JavaScript file (290 KB zipped): every page and all 40 weeks of pregnancy content load before Today can draw. |
| | The Jost font loads from Google and blocks text until it arrives. |
| Ring "renders slowly" | When data does arrive, the sheet under the ring slides up from 40 px over 0.6 s, and the ring's glow is a blurred SVG filter animated forever, which is slow to paint on iPhones. |
| Duel says cycle day 35, 13 DPO, period late | The duel is written once per day on first open and saved. Today's was written before you tapped "positive test", so it kept the cycle context. Nothing rewrites it when the stage changes. |
| Food and energy on Today | `PregnancyToday` still includes `Measure` (energy, protein, fiber, move rulers). |
| Cycle calendar | In pregnancy, Weeks links to the cycle calendar, which mostly shows past periods and a 40-week block. Not useful now. |

## The three numbers at the top

Today shows Sleep, HRV and Temp from Oura. My take for pregnancy:

- **Sleep: keep.** First-trimester tiredness is real, and this is the one that tells you something useful about your day.
- **Temp: drop.** Temperature stays raised early on, but Oura's reading moves with room heat, illness and sleep. A "running cool" day in week 5 reads like a warning, and it isn't a reliable one. Bloom shouldn't put that on the first screen.
- **HRV: replace with resting heart rate.** HRV drifts down through pregnancy and "−6 on your norm" will read like something is wrong. Resting heart rate climbs about 10–20 bpm as blood volume grows; it's a nice "your body is doing the work" number, shown as "up X since your test, typical" and never colored as bad.
- **Third slot: something pregnancy-specific you control.** My pick is today's check-in at a glance (prenatal taken ✓, nausea level). Alternative: days to your next appointment.

## Today, reordered for pregnancy

1. The ring: week, the day's line, due date. Draws instantly (see Speed).
2. Alerts, only when something logged needs a call.
3. **Check-in:** mood, symptoms, prenatal. Moved up because it's the daily action.
4. **What to expect today:** the week's "what's happening" plus today's read (education).
5. Little things.
6. Question of the day and the bump photo.
7. The duel, written for pregnancy.
8. **New, small: next appointment.** Before one is booked: "Most first visits happen around 8–10 weeks; worth calling to book." Questions for the doctor collect here.

Removed from Today: Measure (food rulers and energy). Food logging stays in Log and Notes for when you want it, and the goal engine already switched weight loss off. In Log, food moves below the pregnancy fields.

## Phases

### Phase P1. Fix what's wrong (small, ship today or tomorrow)

- Duel: store the stage with each day; if the saved day's stage differs from now and neither of you has played, write a new one. Test: a TTC duel written in the morning is replaced after a positive test.
- Pregnancy Today: drop `Measure`; reorder as above.
- Top row: pregnancy version (Sleep, resting HR, check-in). Temp and HRV stay in Notes for anyone curious.
- Weeks: "Calendar →" goes away until P4 replaces it.

Done when: tests and typecheck pass; screenshots of Today at week 5 with a stale TTC duel replaced.

### Phase P2. Speed

- **Draw from the last saved copy first.** Keep the last data, settings and targets on the phone and show Today from them right away, then refresh quietly. This is the big one: the ring would appear in well under a second on every open after the first. The partner's phone only ever caches what the partner is allowed to see, and logging out clears it.
- **One trip, not two:** fold the auth check into the data call.
- **Send less:** recent history first (the last ~90 days); older history loads behind it for Insights and Calendar.
- **Split the bundle:** Today and the current week's content load first; other pages, the 40-week library, importers and charts load when opened.
- **Font:** ship Jost with the app and preload it.
- **Ring:** no slide-up on open, a gradient glow instead of a blur filter.
- Measure before and after (time to ring on a cold open and a warm one), on your phone.

Done when: on a warm open the ring and week number are on screen in under 1 s; a cold open is clearly faster than today, with numbers in the write-up.

### Phase P3. Pregnancy Today, polished

The new order, the next-appointment card, resting-HR framing, a calmer first trimester (gentle tone, no countdown pressure in the first weeks). Partner's Today gets the same pass: no food, no body numbers (already the rule), plus the education and the duel.

### Phase P4. Replace the cycle calendar

A pregnancy calendar: appointments and scans, milestones (end of first trimester, anatomy scan window, glucose test), how you felt each day (symptom dots), bump-photo days. Tap a day to see or log it.

## Decisions for you

1. Top row: Sleep · resting heart rate · today's check-in? Or appointment countdown in the third slot?
2. Food on Today: gone entirely, or a single quiet line for prenatal nutrition (folate, protein) linking to Log?
3. Calendar: replace with the pregnancy calendar (P4), or just remove it?
4. Order: P1 → P2 → P3 → P4 as written? P1 and P2 are independent, so they could go together.

## Not in the PRD

`docs/PRD.md` covers pregnancy only as a goal-engine mode (weight off, gain guidance on). These phases are new; once agreed I'll add them to the PRD with their "done when" checks.
