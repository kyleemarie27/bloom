# Bloom: three visual directions

Each direction is one self-contained HTML file with a PNG render (2x, full page) next to it. Each file shows Today, Log and Insights at 390×844, followed by a spec strip covering palette, type, tokens and motion.

| | File | Render |
|---|---|---|
| A | `a-night-garden.html` | `a-night-garden.png` |
| B | `b-apothecary.html` | `b-apothecary.png` |
| C | `c-atelier.html` | `c-atelier.png` |

The fonts come from Google Fonts. I checked that they load in headless Chromium here. Every stack also has a system fallback (Georgia/Didot/Iowan for serifs, system-ui for sans), so each file still works offline.

All three use the same sample day: cycle day 12, fertile window opens in 2 days, 1,240 of 2,050 kcal, protein 72 of 105 g, the wine and sleep pattern (−10, 16 nights vs 67), meditation and HRV (+6 ms), and goals in order (conceive, gentle weight, body composition). None of them uses red for a "bad" number. Anything that lowers a score is shown in bronze/ochre/cognac, and the copy says "typical for you". The Log screens state that nothing saves until she checks it (CLAUDE.md rule 3), and goal 1 is always listed first.

---

## A. Night Garden (dark)

**Concept:** Oura's calm, data-forward night mode in dark-autumn colours. Fine concentric rings, drawn like growth rings, are the signature.

**Why it fits her:** Oura is her clearest reference for "intelligent", and this direction is the most insight-forward of the three. Warm black and espresso with bone type, emerald, deep teal and antique gold are her season at full depth. Dark autumn and dark winter colours look richest on a dark ground.

**Palette roles:** bg `#14110F` warm black · surface `#1E1A17` espresso · surface-2 `#27221E` · line `#352E28` · ink `#F2EBE0` bone · muted `#A99E90` (6.6:1 on surface) · accent-1 `#C9A45C` antique gold (the one thing that matters) · accent-2 `#4FA7AC` deep teal (protein, HRV) · positive `#57B892` emerald (fertile window, helps) · caution `#D39A5E` bronze (lowers a score).

**Type:**
- Numerals are Inter Light 300 at 58 with tabular figures, in the Oura register.
- Headlines are Instrument Serif 400 at 32. It is condensed and editorial, with italics used for warmth ("Good morning, *Kylee*").
- Labels are Inter 500 at 11 in caps, tracked +0.18em.

**Signature details:**
- The cycle ring has its fertile-window arc on an outer orbit.
- A week strip marks the window.
- Two small rings track fuel against the live target.
- A ring watermark sits behind the hero insight.
- The voice field glows emerald while listening.
- The diverging "what moves your sleep" chart has emerald for things that help and bronze for things that lower the score.

**Risks and tradeoffs:**
- It is closest to Oura, so it is the least "only hers" of the three.
- Dark-only can feel heavy at breakfast or in bright sun, so it needs a real light mode (below).
- Gold has to stay rare or it turns into a dashboard.
- Food photos look good on dark, but review rows need care to stay legible.

## B. The Apothecary (warm light)

**Concept:** Aesop restraint on bone paper. Hairline rules, numbers set like a prescription label, and insights written like observations in a field journal.

**Why it fits her:** Aesop's typography and earthy restraint, with Sézane's literate serif. Espresso, oxblood and forest are the darkest, richest version of a light theme, which suits a dark season. Pastels and blush are gone completely.

**Palette roles:** bg `#EFE8DC` bone · surface `#F7F2E9` paper · surface-2 `#E6DDCD` · line `#D3C7B4` · rule `#2B211B` · ink `#2B211B` espresso · muted `#6A5D50` (5.2:1) · accent-1 `#6E1F2C` oxblood · accent-2 `#2F4A3A` forest · positive `#2F5E46` moss · caution `#8A5A14` ochre · gold `#A88443` for decoration only, with `#7E6028` for gold text (4.5:1+).

**Type:**
- Display is Newsreader Light 300 at 92 ("12" as a big lining numeral).
- Headlines are Newsreader 300 at 34, with oxblood italics.
- Body is Hanken Grotesk 400 at 14.
- Labels are Hanken 500 at 10.5 in caps, tracked +0.22em.

**Signature details:**
- A fine-line botanical sprig with a single oxblood bud.
- A 28-segment cycle bar.
- Measuring-scale bars with tick marks for energy and protein.
- A double-ruled "Observation" label box.
- Roman-numeral goal order, with the line "Goal i. always leads."
- A lined-paper talk field.
- Tag tiles with steppers that fill with a forest left rule.

**Risks and tradeoffs:**
- It is the quietest of the three. It is gorgeous and calm, but numbers carry less weight than in A, so it reads as less "intelligent" at a glance.
- Square corners and hairlines need careful touch targets: the steppers are 24 px visually and need 44 px hit areas.
- Positive (moss) and accent-2 (forest) are close. Keep forest for brand and moss for "helps", or merge the two.

## C. L'Atelier (ivory and burgundy)

**Concept:** Sézane warmth cut with Massimo Dutti tailoring. It has Didone numerals at couture scale, burgundy colour-blocks, and a gold dashed top-stitch seam that frames each block.

**Why it fits her:** It is the most fashion-literate of the three and the most "unique to me". Burgundy, aubergine and deep teal on ivory are textbook dark autumn and dark winter, and the gold seam plays the role of her antique-gold accent.

**Palette roles:** bg `#F6F1E8` ivory · surface `#FFFCF6` cream · surface-2 `#EDE5D8` · line `#E0D5C4` · ink `#22161B` aubergine-black · muted `#6E5F66` (5.4:1) · accent-1 `#5C1A2E` burgundy · accent-2 `#3B2340` aubergine · positive `#1F5752` deep teal · caution `#8C5B1E` cognac · seam/gold `#C9A46A` (5.5:1 on burgundy), with `#7F6130` for gold text on ivory · on-dark muted `#D8B9BF` (7:1 on burgundy).

**Type:**
- Display is Bodoni Moda 400 at 124 (the "12").
- Headlines are Bodoni Moda 400 at 36, with burgundy italics.
- Body is Jost 400 at 14, a soft geometric sans in the Futura family.
- Labels are Jost 500 at 10.5 in caps, tracked +0.24em.

**Signature details:**
- A full-bleed burgundy hero on Today.
- A tape-measure cycle scale.
- The gold dashed seam on hero blocks and dividers.
- An aubergine badge for the insight number.
- Chips with Bodoni amounts.
- Recent-food cards with Didone kcal numerals.

**Risks and tradeoffs:**
- Didone hairlines get fragile below about 18 px and on low-DPI screens, so keep Bodoni for display only.
- The minus sign has to come from the sans. Bodoni Moda's minus renders as a hairline; the mock already uses a Jost minus.
- The colour-blocks are dramatic. They would need a calmer variant for pregnancy loss or hard-stop states.
- This is the most custom work to build, because of the dashed-seam borders and block layout.

---

## Recommendation: A (Night Garden), with B's editorial details and a bone light mode

Her three words are aesthetic, helpful and intelligent, and her favourite part of the app is Insights. Direction A makes data the hero in the way Oura does: rings, scores, a clean diverging chart and big light numerals. Her season reads richest on a dark ground. The Oura look is the risk, and B and C fix it. Bring in:

1. B's hairline rules, roman-numeral goal order and "Observation" voice for insight cards.
2. C's serif-italic warmth for greetings and pattern headlines (Instrument Serif already does this).
3. B's bone/espresso palette as the light mode, so the app has one system with two lights, not two brands.

If she wants something that feels more like fashion than a wearable, C is the bolder pick, with A's charts inside it. The cheapest test is to show her the three PNGs side by side and ask which one she would want to open at 7 am.

### Proposed tokens (replace `:root` in `src/styles.css`)

These are the current tokens in `src/styles.css`: `--bg --surface --surface-2 --ink --muted --line --brand --brand-ink --brand-soft --period --period-soft --follicular --follicular-soft --fertile --fertile-soft --fertile-ink --ovulation --ovulation-soft --luteal --luteal-soft --low --high --peak --preg --preg-soft --urgent --urgent-soft --shadow --radius --serif --sans`. There is a dark block under `prefers-color-scheme: dark` with a `[data-theme="light"]` override.

Every existing name is kept, so no component changes are needed. Three new tokens are added: `--accent`, `--positive` and `--caution`. The plan is to flip the default to dark, keep a bone light theme, and use `[data-theme]` for both overrides.

```css
:root {                      /* Night Garden: default (dark) */
  --bg: #14110F;             /* was #fbf6f3 blush */
  --surface: #1E1A17;
  --surface-2: #27221E;
  --ink: #F2EBE0;
  --muted: #A99E90;          /* 6.6:1 on surface */
  --line: #352E28;
  --brand: #C9A45C;          /* antique gold, was #b4475f pink */
  --brand-ink: #14110F;
  --brand-soft: #2E271C;
  --accent: #4FA7AC;         /* NEW deep teal: protein, HRV */
  --positive: #57B892;       /* NEW emerald: helps / good to know */
  --caution: #D39A5E;        /* NEW bronze: lowers a score; never red */
  --period: #C46A7E;         --period-soft: #3A2026;   /* oxblood-rose, 4.7:1 */
  --follicular: #57B892;     --follicular-soft: #1D2E26;
  --fertile: #4FA7AC;        --fertile-soft: #1B3133;  --fertile-ink: #DDF1F1;
  --ovulation: #7CC4C4;      --ovulation-soft: #1F3A3B;
  --luteal: #A08CC4;         --luteal-soft: #2A2335;   /* aubergine */
  --low: #857A6E;            /* decorative only (4.1:1): pair with a label */
  --high: #C9A45C;           --peak: #C9A45C;
  --preg: #D39A5E;           --preg-soft: #33261A;     /* bronze */
  --urgent: #D98A8F;         --urgent-soft: #3A1E24;   /* "call your doctor" only: warm, not siren red */
  --shadow: 0 1px 2px rgb(0 0 0 / .35), 0 12px 32px rgb(0 0 0 / .35);
  --radius: 20px;            /* + --radius-lg: 28px; --radius-sm: 12px */
  --serif: "Instrument Serif", "Iowan Old Style", Georgia, serif;
  --sans: "Inter", system-ui, -apple-system, "Segoe UI", sans-serif;
  color-scheme: dark;
}
:root[data-theme="light"] {  /* bone light mode (Apothecary palette) */
  --bg: #EFE8DC; --surface: #F7F2E9; --surface-2: #E6DDCD; --line: #D3C7B4;
  --ink: #2B211B; --muted: #6A5D50;
  --brand: #7E6028; --brand-ink: #F7F2E9; --brand-soft: #EADFC8;
  --accent: #245A5C; --positive: #2F5E46; --caution: #8A5A14;
  --period: #7A2638;     --period-soft: #EBD9D9;
  --follicular: #2F5E46; --follicular-soft: #DCE5DC;
  --fertile: #245A5C;    --fertile-soft: #D6E3E1; --fertile-ink: #163A3B;
  --ovulation: #1D4E63;  --ovulation-soft: #D3E0E4;
  --luteal: #5A3A6E;     --luteal-soft: #E4DBE6;
  --low: #8C8173; --high: #7E6028; --peak: #7E6028;
  --preg: #8A5A14;       --preg-soft: #EFE0C8;
  --urgent: #8B2E3C;     --urgent-soft: #F0DCDC;
  --shadow: 0 1px 2px rgb(43 33 27 / .06), 0 8px 24px rgb(43 33 27 / .08);
  color-scheme: light;
}
```

For fonts, swap the Fraunces/Inter link in `index.html` for `Instrument+Serif:ital@0;1&family=Inter:wght@300;400;500;600`.

All ink/muted/accent text pairs above pass WCAG AA (4.5:1) on their surface. I checked them with a contrast script. `--low` in light mode (3.4:1) and in dark mode (4.1:1) is for decorative dots and bars only, so give it a text label beside it.

### Dark and light mode guidance

- **Default to dark.** It is the brand, it suits her season, and she uses the app at night. Offer "Bone" (light) and "Match system" in You → Appearance. Store the choice in `data-theme`, as the code does now.
- **Build each mode on purpose, not by inverting the other.** Colours on dark are lifted one step (emerald `#57B892` on dark, moss `#2F5E46` on light), and each pair is checked against its own surface.
- **Gold is for emphasis only.** Use it for one item per screen (the hero insight number or the active ring). Teal is for protein and HRV, emerald for "helps", bronze for "lowers". Text always uses ink or muted, never a series colour.
- **Charts:** one axis per chart. Use small multiples for sleep and HRV, as in the mocks, never a dual axis. Mark events (drinks, meditation) as dots with a legend, and always add the n ("16 vs 67 nights").
- **Pregnancy and hard stops:** keep the same palette, swap the hero ring for a week ring, and use bronze for pregnancy. For loss or hard-stop screens, remove accents and rings entirely and use ink on surface only.
- **Partner view:** use the same theme and the same components. The fuel, weight and goal blocks are simply absent.
- **Motion:** rings draw in once per day, chips spring on tap at 220 ms, and the mic breathes. Honour `prefers-reduced-motion` by showing the end states with no animation.
