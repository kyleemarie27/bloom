# Bloom UX audit

Dec 5, 2026 · Based on screenshots in `outputs/design-audit/current/` (sample data) and the code in `src/`.

---

## 1. Verdict in 5 bullets

1. **Two apps share one tab bar.** The original fertility app (prediction, Duel, cycle bar, check-in) is stacked on top of the newer health layer (goal mode, food, weight, movement), and neither knows the other is there. Today is 2,645 px of cards in no particular order, and the Daily Duel game sits above her cycle phase.
2. **The same thing lives in three places.** Food shows on Today, Log and the Food page. The full check-in form shows on Today and on Log. Goal mode is explained on Today, the Food page and Settings. With no single home for anything, nothing feels finished.
3. **Logging is broad but slow.** Log is one long form: the day story, 13 tags, food, about 30 cycle chips, BBT, notes and LH. The fastest path ("Tell Bloom about your day") is there, but it looks like a textarea and doesn't feel like the main way in.
4. **Insights is her favorite screen and it's buried.** The patterns are the most "intelligent" thing in Bloom, but they sit under four cycle stat tiles, read as repeated sentences, and share the page with empty LH and temperature cards. In pregnancy, Insights disappears from the tab bar altogether.
5. **Settings is a manual, not a control panel.** It runs 8,856 px: developer instructions for Oura (env vars, redirect URIs), about 40 identical "Device · Chrome" rows, five separate Save buttons, and a paragraph of explanation on every card.

---

## 2. Audit by screen

| Screen | What works | What doesn't | Sev |
|---|---|---|---|
| **01 Today** | The ovulation window is big and confident. The cycle bar is a good visual. The food bars put the live target (green tick band) next to what she's eaten. Weight shows the 7-day average, not today's number. | No hierarchy: prediction, then **Duel**, then cycle, goal line, food, body, then a full check-in form. "Where am I?" answers twice (prediction card and cycle card), and goal mode answers twice (pill and sentence). Food explains itself in two grey paragraphs. The check-in form is a copy of Log. The security banner takes the top spot. "+ Add", "More →" and "See what Ty sees" trail off at the end. | High |
| **02 Calendar** | Clean month grid. The Cycle / Movement toggle is a good pattern. | The legend has 8 items in two styles (filled and dashed), with "likely" and "backup" windows looking almost the same. "Back to today" repeats the tab bar. Tapping a day opens Log, which is a form, when she wanted a summary. | Med |
| **03 Log** | Everything is in one place. Tags with emoji are fast. Pregnancy tests are a tap. | 2,735 px. "Tell Bloom" reads as instructions plus a textarea, and "Talk" is a small secondary button. Tags, food and cycle are three cards with three header styles. Food rows use red ✕ (Log) and "Remove" (Food page). Duplicate meals ("Egg, Sourdough toast" twice) aren't grouped. The cycle section has six groups of chips with nothing collapsed, so mood chips sit at the same weight as flow. | High |
| **04 Food day** | The macro bars and nutrient list are what she asked for ("good to know" tone is right). "How your target is built" is tucked away as an expander, which is right. | The page is titled "Today" (it's food). Calories show four numbers (1,442, the 2,120–2,320 range, the 1,759 floor, and the 2,220 target in another card). The hero sentence is a 30-word conditional. Alcohol at 28 / 14 g has no visual difference from fiber. Each nutrient carries a one-line food tip, so the page is copy-heavy. | Med |
| **05 Insights** | Patterns are the hero content. The weight chart has the cycle-phase band and set-point band (very Oura). DEXA tiles. "On track?" status grid. Cycle history bars. | The top four tiles are cycle-only and one shows "—". Patterns are sentences repeated per metric ("When you have a drink, your sleep… / HRV… / resting HR…") instead of grouped by cause. There's no link from a pattern to a goal or an action. LH and temperature show empty states with long explanations. "What your lean mass sets" is target math that belongs on Food. There's no "this week" summary. The page is 3,712 px with no section nav. | High |
| **06 Ask** | Calm, and the starter chips help. | The chips are cycle-only and ignore food, weight and patterns. The empty middle is wasted. "Ask about this →" links are scattered across Insights but use different wording. | Low |
| **07/08 Settings** | Goals ranking is clear (1–4 badges). The "Today's limits" box is honest. | See bullet 5. Plus: goals are edited as forms with "On" checkboxes. "Today's limits" is status info, not a setting. Partner names sit inside "Trying to conceive". The Premom chart, cycle defaults and two-week-wait list are each a full card. Mobile reaches Settings only through a gear on Today; desktop has it in the sidebar. | High |
| **09 Import** | A friendly wizard with clear choices. | Fine as onboarding. As a Settings action it should be a sheet, not a full page with a progress bar. | Low |
| **10 Memories** | — | A dead end outside pregnancy: one sentence and "Back to today". | Low |
| **11 Desktop** | The sidebar is good. | One 730 px column on a 1280 px screen, so the desktop is just the phone layout made wider. Two columns (status on the left, insights on the right) would use the space. | Med |
| **20 Preg Today** | The baby-size hero is genuinely delightful. "In 21 days…" adds anticipation. Little things checklist. Bump day. | **The Duel shows an ovulation question while she's pregnant** (mode leak). "How are you feeling?" uses emoji faces; Log uses chips (two mood systems). The food card's "Weekly review: adjusted to 2,950" sits outside its own 2,710–2,910 range, and "(demo mode)" leaks into the copy. | High |
| **21 Preg Weeks** | Lovely illustrations. "You're here" highlight. | A 42-row list, 4,618 px, where every week has equal weight. It should open on this week, with past and future collapsed. | Med |
| **22 Preg Doctor** | Strong, useful structure: schedule timeline, questions, printable summary. | Section headers are uppercase with emoji icons, a third header style. The visit summary date pickers sit at the top of the summary. | Low |
| **23 Preg Log** | Warning signs carry their own label. | The **Tags still offer Alcohol and Sauna** in pregnancy. Warning signs are just chips, with no follow-up action when tapped. Water uses a stepper while other amounts use free text. | High |

**Concepts that show up in more than one place**

| Concept | Where it appears today | Proposed single home |
|---|---|---|
| Food / fuel | Today card, Log card, Food page, Settings (limits), Insights (DEXA math) | Today (gauge) → Fuel sheet; logging only through **+** |
| Day check-in | Today (full form), Log, Preg Today (emoji mood) | **+** sheet only; Today shows a one-line summary |
| "Where am I" | Prediction card, cycle card, Log header, goal line | One hero on Today |
| Goal mode | Today pill and sentence, Food card, Food page footnote, Settings | One `ModePill` that opens an explain sheet |
| Movement | Today card, Calendar toggle, Settings | Today ring + Insights › Body; goals in Settings |
| "Ask about this" | 5+ link styles | One `AskChip` component |

---

## 3. Copy audit

**Worst offenders, rewritten**

| # | Where | Before | After |
|---|---|---|---|
| 1 | Settings › Goals | "Ranked: a higher goal can pause a lower one, never the reverse. Conceiving always comes first, so the cycle decides which days can be deficit days. Bloom works out each goal's mode every day; everything else reads from it." | "Higher goals pause lower ones. Conceiving always comes first." |
| 2 | Today › Food | "You've moved more than usual today: +165 kcal. Updates through the day as Oura syncs · last change 8:20 PM. Target is now 2,220, down 10, because less of the day is left for moving…" | "**2,220** today · +165 for extra movement" (tap → *Why this number*) |
| 3 | Food day hero | "If you're done for the day, a snack with some protein would bring you up to your floor of 1,759." | "Room for a protein snack. 17 g closes the gap." |
| 4 | Insights › Patterns intro | "Days with each tag, food or workout, compared with days without, on the next night's Oura numbers and the next morning's weigh-in. Adjusted for where you are in your cycle. Patterns in your data, not proof of a cause." | "What your days do to the next night. Phase-adjusted · patterns, not proof." |
| 5 | Pattern rows (×3) | "When you have a drink, your sleep score the next night runs 10 points lower (16 days vs 67)." | One card, **Alcohol → next night**: Sleep −10 · HRV −10 ms · RHR +3.8 · *16 nights vs 67* |
| 6 | Settings › Movement | "Per week, Sunday to Saturday. A session counts when it's logged (here, in Oura or in Apple Health) as that type, with no minimum length. Walks add to calories burned but never tick off a goal." | "Weekly, Sun–Sat. Walks count toward fuel, not goals." |
| 7 | Settings › Oura | "One-time setup (about 5 minutes)" plus 5 steps with env vars | "Oura · Connected · synced 6:02 AM" (setup steps move to the README) |
| 8 | Settings › Partner | "Give your partner a separate password, so yours stays yours. Your partner will see your check-ins and can add doctor questions, but can't change your logs or settings." | "Ty's login. Sees your cycle and check-ins. Never body, food or health records." |
| 9 | Log › Tell Bloom | "What you ate, how you moved, how you felt, anything that happened. Bloom sorts it into food, tags and your log, and you check it before it saves." | Placeholder: "Tell me about your day…" · footnote: "You'll review before anything saves." |
| 10 | Insights › DEXA | "Fat-free mass 102.3 lb (46.4 kg)… Calorie floor: 35 kcal × 46.4 kg = about 1,624 kcal… Maintenance days aim near 45 × 46.4 = 2,088…" | "Lean mass sets your protein: **98 g**. [How]" |
| 11 | Today goal line | "Maintenance · This week: maintenance. Your fertile window is open, so no new restrictions." | "Maintenance · window open" |
| 12 | Insights › Temperature empty | "After a cycle or two, Bloom will show your own pattern here: when your temperature rises after LH peaks…" | "Your temperature pattern appears after one full cycle." |
| 13 | Preg food | "−2.9 lb so far; the typical range for week 15 is 2.7–6.4 lb. Bloom adds a little food to help. Worth mentioning at your next appointment." | "A little under the typical range for week 15. Bloom added a bit more food. Worth asking about at your next visit." |

**Voice rules for the new Bloom**

1. **Number first, words second.** Lead with the figure ("2,220"), then add at most 6 words of context.
2. **One sentence per card.** Any explanation goes behind a "Why" or "How" tap, never in grey paragraphs.
3. **Speak to her, not about the system.** Write "your sleep dips" instead of "Bloom counts what you've actually done".
4. **Calm verbs, no verdicts.** Use "typical", "worth asking about", "room for". Never "over", "failed", "behind" or "great job losing".
5. **Name the goal it serves.** Every insight ends in a tie to a goal or an action ("→ for conceiving: skip it in the wait").
6. **Mode-aware or silent.** If a line doesn't fit the current mode (pregnancy, the wait, loss), it doesn't show.
7. **Every word earns its place.** Cut "you can", "simply", "Bloom will". Labels are nouns ("Fuel", "Body"). Buttons are verbs ("Save all").
8. **Warm, not cute.** Delight comes from visuals and timing (baby size, streaks), not exclamation marks.

---

## 4. Opportunity analysis

Ranked by impact ÷ effort (H=3, M=2, L=1).

| Rank | Opportunity | Impact | Effort | Notes |
|---|---|---|---|---|
| 1 | **Settings rebuilt as list rows** (status + chevron, detail screens behind them) | H | L | Cuts about 85% of the length. Collapse the devices list to "4 devices · Log out others". Move the Oura how-to out of the app. |
| 2 | **One capture button (+)**: voice-first sheet with quick tags, recent foods and "more fields" | H | M | Removes the check-in from Today and the food card from Log. Talk is the default; the review-before-save rows already exist. |
| 3 | **Today reordered around 3 questions** (where am I, fuel vs live target, one next action) | H | M | Duel, body and check-in move below the fold or elsewhere. |
| 4 | **Patterns grouped by cause**, each with a goal tie and an action | H | M | The code already computes them; this is mostly presentation. |
| 5 | **Fuel gauge**: one ring with a live target tick plus 3 macro bars and one sentence | H | L | Replaces four numbers and two paragraphs. |
| 6 | **Mode-leak fixes** (Duel cycle questions and Alcohol/Sauna tags in pregnancy; "(demo mode)" in copy; out-of-range review number) | H | L | Trust issues. Ship first. |
| 7 | **"This week" insight digest** at the top of Insights (3 cards: best lever, trend, what's next in the cycle) | H | M | Becomes the Sunday check-in from PRD M6. |
| 8 | **Insights in pregnancy** (sleep, weight-gain band, symptoms over weeks) instead of hiding it | M | M | |
| 9 | **Personal palette and identity**: dark-autumn tokens, her name in the greeting, her own tags first | M | L | A visual-design pass. |
| 10 | **Delight moments**: ring-close animation, "3 nights held" temperature confirmation, Weeks opening on this week, a monthly "your cycle in one card" share | M | M | |
| 11 | **Desktop two-column** layout | L | M | |
| 12 | **Calendar day tap opens a summary sheet**, with Edit leading to the form | M | L | |

---

## 5. Proposed information architecture

**Tab bar: 4 tabs + a center capture button.** Settings moves to an avatar in the Today header.

```
 Today      Cycle      ( + )      Insights      Ask
 (sun)    (circle)   capture     (spark)     (chat)
```

In pregnancy, **Cycle** becomes **Pregnancy**: the same slot with the same icon family (a sprout), so muscle memory carries over.

```
Bloom
├── Today ............ hero (cycle/pregnancy), Fuel gauge, Next best thing, day summary, Us (Duel)
│     └── Fuel sheet ...... macros, nutrients, meals, "Why this number"   (was #/food)
├── Cycle ............ calendar (Cycle | Movement), cycle history, LH curve, temperature, On track?
│   [Pregnancy] ....... This week (opens on current week), Weeks list, Doctor, Memories
├── (+) Capture ...... Talk / Type / Snap · quick tags · recent foods · weight · workout
│                       · cycle fields (flow, mucus, test, LH) · More fields
│                       → Review rows → Save all
├── Insights ......... This week · Patterns · Body (weight, DEXA, movement, labs)
└── Ask .............. chat + context chips (from wherever she came from)

Avatar (top-right of Today) → Settings
   Goals › · Movement goals › · Cycle & the wait › · Connections (Oura, Apple Health) ›
   Partner › · Your data (import, export, undo) › · Security › · About
```

**Merged, cut or moved**

| Item | Fate |
|---|---|
| Log tab | → the **+** sheet. The date-scoped form survives as "Edit day" from the Calendar summary. |
| Food page | → the Fuel sheet from Today. |
| Check-in on Today | Cut (replaced by a one-line day summary that opens +). |
| Body card on Today | Weight and workouts move into **+**; trends live in Insights › Body; the movement ring stays as a small Today tile. |
| LH / temperature / cycle history / On track? | Insights → Cycle tab (they describe the cycle, not optimization). |
| "What your lean mass sets", "Today's limits" | → Fuel › "Why this number". |
| Premom chart, cycle defaults | → Settings › Cycle & the wait (collapsed). |
| Install / Oura setup instructions | Out of the app (README, or a one-time banner when not installed). |
| Memories | → Pregnancy tab. Hidden outside pregnancy. |
| Import | → a sheet from Settings › Your data. |
| Daily Duel | Bottom of Today as a compact "Us" card, mode-aware. |

**Partner view:** Today (her cycle or pregnancy hero, "how to help", Us/Duel), Cycle/Pregnancy (calendar, Weeks, Doctor questions) and Ask. There is no **+**, no Insights tab and no Fuel. Every partner screen is built from the partner-safe payload, so cutting tabs is defense in depth, not the defense itself.

---

## 6. Key screen specs

### Today: answers 3 things in 5 seconds

```
┌──────────────────────────────────────┐
│ Sat, Dec 5                      (K)  │  avatar → Settings (dot if setup needed)
│ ╭─────────╮  Follicular · day 8      │
│ │  cycle  │  Window opens Thu        │  1 Where am I (CycleRing)
│ │  ring   │  ● Maintenance           │    ModePill → explain sheet
│ ╰─────────╯                          │
├──────────────────────────────────────┤
│ FUEL      1,442 / 2,220   ◔ live     │  2 FuelGauge, live target tick
│ P ▇▇▇▇▇▇▇░ 88/105  C ▇▇░ F ▇▇▇▇░     │
│ Room for a protein snack.            │
├──────────────────────────────────────┤
│ ✦ Skip the wine tonight: last 16     │  3 NextActionCard (from Patterns
│   times sleep ran 10 pts lower.      │    + goal state), with AskChip
│   [Why] [Ask]                        │
├──────────────────────────────────────┤
│ Today: yoga 45 · 3 meals · bloating  │  day summary row → opens +
│ Movement ◔ 2/3 · Weight 138.6 ↘      │  StatTiles (partner never sees)
├──────────────────────────────────────┤
│ Us · Daily Duel  (compact)           │
└──────────────────────────────────────┘
```
- **Priority:** hero → fuel → one action → summary → Us.
- **States:** *Empty* (new user): the hero shows "Log your last period" plus import. Fuel is hidden until the first meal. The action card reads "Tell Bloom about your day". *Building* (under 2 weeks): the action card shows progress ("Patterns unlock in 4 more nights"). *Normal:* as drawn. *Wait (after ovulation):* the hero shows the test date, not a countdown; the action card draws from the wait list. *Pregnancy:* the hero is the baby-size art and the Fuel ring switches to the gain band.
- **Removed:** the full check-in, the prediction/cycle duplicate, the goal paragraph, the food paragraphs, the security banner, and the "+ Add / More / See what Ty sees" footer (the last goes to Settings › Partner › Preview).

### + Capture: one fast entry

```
┌──────────────────────────────────────┐
│          ( 🎙  hold to talk )         │  voice default, type/snap toggles
│  Type   ·   Snap   ·   Talk          │
├──────────────────────────────────────┤
│ Quick  [🍷 1 +] [☕ late] [🧘 10m]     │  TagChips, her most-used first
│        [💊 Mg] [🔥 Sauna] [+]        │  (mode-filtered)
│ Recent [Eggs+toast] [Yogurt bowl]    │  one-tap combos
│ Body   [Weight] [Workout] [Flow] [LH]│  each opens a mini sheet
│ More fields ›                        │  mucus, symptoms, mood, BBT, notes
└──────────────────────────────────────┘
→ Review: editable rows grouped Food / Tags / Body / Cycle → [Save all]
```
- **States:** *Empty:* example prompt chips ("Yoga at 7, eggs, stressful afternoon"). *Parsing:* a shimmer over the row skeleton. *Review:* rows with confidence dots, where any low-confidence row asks one question. *Saved:* a toast with Undo, and Today animates the changes.
- **Removed:** cycle chips laid out flat by default, the three card headers, red ✕ deletes.

### Insights: "how to optimize toward my goals"

1. **This week** (3 InsightCards, swipeable): the best lever, the trend vs goal ("7-day avg 138.6 · ~0.3 lb/wk, inside cap"), and the next cycle event.
2. **Patterns** (FilterChips: All · Sleep · HRV · RHR · Weight). One card per cause, with deltas as small diverging bars, a goal tag ("for conceiving", "for set point") and an AskChip. "Show more" after 4.
3. **Body:** weight chart (keep as is), DEXA tiles, movement ring history, labs.
- **States:** *Building:* each section shows a quiet progress meter ("Patterns: 9 of 14 days") instead of grey prose. *Pregnancy:* weight becomes the gain band and food patterns stay. *Partner:* not shown.
- **Removed:** the 4 cycle stat tiles, LH, temperature, On track? and cycle history (all moved to Cycle), and the DEXA math.

### Settings: radically shorter (about 1 screen)

```
Kylee & Ty                         ›   names, partner preview
Goals        Conceive · Set point 135   ›
Movement     Strength 2 · Yoga 1 · Cardio 1 ›
Cycle & the wait                   ›
Connections  Oura ● · Apple Health ○ ›
Your data    Import · Export · Undo ›
Security     Own password set · 4 devices ›
About · Install · Log out
```
- One row per area, each with a live status value. Detail screens save on change (no Save buttons). Explanations appear only as a single footnote line on detail screens.
- **Removed:** the device list over 5 (collapsed), the Oura steps, install instructions, "Today's limits" and the paragraph intros.

---

## 7. Component inventory

| # | Component | Use |
|---|---|---|
| 1 | **CycleRing** | Phase dial with day, window arc and test date. Has a pregnancy variant (week/trimester). |
| 2 | **FuelGauge** | Calorie ring with a live-target tick and floor marker; no red state. |
| 3 | **MacroBar** | Thin bar plus value/target; the nutrient variant has a "typical" band. |
| 4 | **StatTile** | Big number, label and optional delta/trend arrow (weight, DEXA, movement). |
| 5 | **InsightCard** | Cause → effects (diverging mini-bars), sample size, goal tag, actions. |
| 6 | **NextActionCard** | One sentence with an icon, Why and Ask. |
| 7 | **ModePill** | Goal mode chip (Deficit / Maintenance / Wait / Pregnancy) → explain sheet. |
| 8 | **TagChip** | Toggle, with an optional amount stepper and emoji; mode-filtered. |
| 9 | **ChipGroup / Segmented** | Single and multi select (flow, mucus, filters, ranges). |
| 10 | **CaptureSheet** | Bottom sheet with Talk / Type / Snap, quick rows and More fields. |
| 11 | **ReviewList** | Editable AI-parsed rows with confidence, one question, Save all and Undo. |
| 12 | **ExplainSheet** | "Why this number": formula and limits in plain words. |
| 13 | **TrendChart** | Dots, average line, goal band and phase background (shared by weight, temperature, HRV). |
| 14 | **ListRow** | Settings and summary row: label, status value, chevron. |
| 15 | **BuildingState** | Progress meter plus one line ("4 more nights"), replacing empty prose. |
| 16 | **AskChip** | "Ask about this" in one style, carrying context into Ask. |

---

## 8. Open questions for Kylee

1. **Daily Duel:** keep it on Today (compact, at the bottom), or move it to the partner-facing "Us" space only?
2. **Voice by default:** should + open listening straight away (hold to talk), or open on the quick-tap grid with Talk one tap away?
3. **Numbers on Today:** do you want calories as a number at a glance, or would a ring with "room for…" language feel better day to day?
4. **Cycle vs Insights:** are LH curves and cycle history "insights" to you, or reference material you'd look up on the Cycle tab?
5. **Your palette:** for dark autumn/winter, should Bloom lean deep and moody (aubergine, espresso, forest, as in Oura and Aesop) or stay light with deep accents (Sézane, Massimo Dutti)?
