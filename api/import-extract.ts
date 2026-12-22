import type { VercelRequest } from "@vercel/node";
import type { BetaContentBlockParam } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { levelForRatio, normalizeRatio } from "../shared/lh.js";
import { cleanScan, parseScanText } from "../shared/scans.js";
import type { ImportBundle, Scan } from "../shared/types.js";
import { cleanBodyScan, REGION_KEYS } from "../shared/body.js";
import { method, requireRole, route } from "./_lib/auth.js";
import { askJson, askText, fakeAi } from "./_lib/claude.js";
import { HttpError } from "./_lib/db.js";
import { cleanMealItem, MEAL_SLOTS, type MealItem } from "../shared/food.js";
import { loadFoods } from "./_lib/food.js";
import { cleanDayEntry } from "../shared/dayEntry.js";
import { TAG_CATALOG } from "../shared/tags.js";
import { loadTags } from "./_lib/tags.js";

const SYSTEM = `You convert exports, reports and screenshots from period and fertility apps (Clue, Premom, Flo, Natural Cycles, Ovia, spreadsheets) into structured daily records.

Rules:
- Use YYYY-MM-DD dates. US apps like Premom write dates as MM/DD. If the year isn't shown, infer it from context.
- flow is one of none, spotting, light, medium, heavy. Use "medium" when a period day is marked without an intensity.
- LH tests go in lhTests. ratio is the Premom-style T/C ratio from 0.0 to about 1.6 (convert percentages: 85% means 0.85). level is low (<0.5), high (0.5–0.99) or peak (≥1.0). If only Positive/Negative is shown, use level peak/low and ratio null.
- intercourse is true only for actual sex, not for sex-drive or libido entries.
- cervical_mucus is one of dry, sticky, creamy, watery, egg_white.
- Only include what's actually in the source. Don't invent days. Put anything you weren't sure about in warnings.`;

const LAB_TRANSCRIBE_SYSTEM = `You copy lab reports into plain text, exactly, for a person who will check every line.

Output only this format, nothing else:
Date: YYYY-MM-DD   (the collection or service date; if several, one "Date:" line before each group)
Test name | value | unit | reference range | flag

Rules:
- One line per result. Copy the value exactly as printed ("<5", "Non Reactive", "2.10"). Tests still in progress: value "Pending".
- reference range as "low-high", ">60", "<199" or empty. flag is "high", "low" or empty, from the report's H/L marks.
- Keep the report's test names. Don't add commentary, headers, totals or interpretations. Don't skip anything, even normal results.
- If something is unreadable, write the line with value "?" rather than guessing.`;

export const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["dayLogs", "lhTests", "warnings"],
  properties: {
    dayLogs: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["date"],
        properties: {
          date: { type: "string" },
          flow: { type: "string", enum: ["none", "spotting", "light", "medium", "heavy"] },
          intercourse: { type: "boolean" },
          symptoms: { type: "array", items: { type: "string" } },
          mood: { type: "string" },
          cervical_mucus: { type: "string", enum: ["dry", "sticky", "creamy", "watery", "egg_white"] },
          bbt: { type: "number" },
          pregnancy_test: { type: "string", enum: ["negative", "positive", "faint"] },
          notes: { type: "string" },
        },
      },
    },
    lhTests: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["date", "ratio", "level"],
        properties: {
          date: { type: "string" },
          ratio: { type: ["number", "null"] },
          level: { type: "string", enum: ["low", "high", "peak"] },
        },
      },
    },
    warnings: { type: "array", items: { type: "string" } },
  },
};

const MAX_TEXT = 400_000;

const SCAN_SYSTEM = `You read pregnancy ultrasound reports (screenshots, PDFs or pasted text from a patient portal) and copy the results into structured fields. Copy; don't interpret.

Rules:
- Lengths in millimetres (convert cm × 10). Heart rate in bpm. Weight in grams.
- msd is the mean gestational sac diameter. If only three sac dimensions are given (e.g. "10.0 mm x 12.0 mm x 8.0 mm"), put them in sacDims and leave msd empty. If one "GS" size is given, that's msd.
- crl is crown-rump length. fhr is fetal heart rate / cardiac activity rate.
- intrauterine: "yes" if the report says the location is intrauterine.
- reportedDays: the gestational age the report gives for the scan, in total days (5w 5d = 40). reportedDue: an EDD printed on the report.
- followUp: the plan in a few words, e.g. "Recheck in 12 days for an embryo".
- date: the exam date in YYYY-MM-DD if shown, otherwise "".
- Ignore the uterus, ovary and cervix sizes; mention anything unusual about them in notes, briefly and in the report's own words.
- Fill every field. For anything the report doesn't give, use 0 for numbers, "" for text, "unknown" for the yes/no findings, and [] for sacDims when there are no three sac dimensions.
- The yes/no findings are "yes" if the report says visualized/seen/present, "no" if it says not visualized/absent.
- Put anything you weren't sure about in warnings.`;

// Every field is required and none is a union type. The API rejects schemas with more than 16
// nullable/union fields, and many optional fields compile too slowly, so "not given" is spelled
// out instead: 0 for numbers, "" for text, "unknown" for findings. fromAi() turns those into nulls.
const n = { type: "number" };
const t = { type: "string" };
const seenEnum = { type: "string", enum: ["yes", "no", "unknown"] };
export const SCAN_FIELDS = {
  date: t, msd: n, sacDims: { type: "array", items: { type: "number" } },
  yolkSac: n, crl: n, fhr: n, nt: n, bpd: n, hc: n, ac: n, fl: n, efw: n, efwPercentile: n,
  intrauterine: seenEnum, yolkSacSeen: seenEnum, embryoSeen: seenEnum, heartbeatSeen: seenEnum,
  babies: n, reportedDays: n, reportedDue: t, followUp: t, notes: t,
};

/** The AI's "nothing here" values (0, "", "unknown") back to nulls, and yes/no to booleans. */
export function fromAi(scan: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(scan).map(([k, v]) => [
    k,
    v === "yes" ? true : v === "no" ? false : v === "unknown" || v === "" || v === 0 ? null : v,
  ]));
}
export const SCAN_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["scan", "warnings"],
  properties: {
    scan: { type: "object", additionalProperties: false, required: Object.keys(SCAN_FIELDS), properties: SCAN_FIELDS },
    warnings: { type: "array", items: { type: "string" } },
  },
};

const TRANSCRIBE_SYSTEM = `Transcribe the text of an ultrasound report exactly as written, line by line, keeping labels, numbers and units. Output only the report text: no commentary, no formatting.`;

/**
 * Read a report two independent ways. First structured extraction; if that fails for any reason
 * (an API error, a timeout, nothing usable), a plain transcription parsed by the app's own reader.
 */
export async function readScanReport(
  date: string,
  structured: () => Promise<{ scan: Record<string, unknown>; warnings: string[] }>,
  transcribe: () => Promise<string>,
): Promise<{ scan: Scan | null; warnings: string[] }> {
  try {
    const out = await structured();
    const fields = fromAi(out.scan);
    const scan = cleanScan({ ...fields, date: (fields.date as string) || date });
    if (scan) return { scan, warnings: out.warnings };
    console.error("Structured scan read found nothing usable; transcribing instead.");
  } catch (e) {
    console.error(`Structured scan read failed (${(e as Error).message}); transcribing instead.`);
  }
  const text = await transcribe();
  const { raw, found } = parseScanText(text, date);
  const scan = found >= 2 ? cleanScan(raw) : null;
  return { scan, warnings: scan ? ["Double-check every number against your report."] : [] };
}

/** Vercel stops functions at 60 s; give up a little earlier with a message the app can show. */
function within<T>(ms: number, p: Promise<T>): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, reject) => setTimeout(() => reject(new HttpError(504, "Reading the report took too long. Paste the report's text instead: it reads instantly.")), ms)),
  ]);
}

const FAKE_SCAN = {
  // Shaped like a real answer: every field filled, with 0 / "" / "unknown" for what isn't there.
  scan: {
    date: "", msd: 0, sacDims: [10, 12, 8], yolkSac: 0, crl: 0, fhr: 0, nt: 0, bpd: 0, hc: 0, ac: 0, fl: 0, efw: 0, efwPercentile: 0,
    intrauterine: "yes", yolkSacSeen: "yes", embryoSeen: "no", heartbeatSeen: "unknown",
    babies: 0, reportedDays: 40, reportedDue: "", followUp: "Recheck in 12 days for an embryo", notes: "",
  },
  warnings: ["(demo mode)"],
};

const DEXA_SYSTEM = `You read DEXA body composition reports (BodySpec and similar: PDFs or photos) and copy the results into fields. Copy; don't interpret.

Rules:
- Use the most recent scan in the report (reports often include earlier scans for comparison). date is its scan date, YYYY-MM-DD.
- Pounds for masses (convert kg × 2.2046). bodyFatPct is total body fat %. totalLb is total mass, fatLb fat tissue, leanLb lean tissue (without bone), bmcLb bone mineral content.
- visceralLb is visceral adipose tissue (VAT) mass in lb; if only volume (in³) is given, leave it 0 and mention the volume in warnings.
- bmd is total bone mineral density in g/cm². boneT and boneZ are its T-score and Z-score (they can be negative).
- regions: fat % for arms, legs, trunk, android and gynoid, and agRatio (the android/gynoid ratio).
- provider is the company name if shown, e.g. "BodySpec".
- Fill every field. For anything the report doesn't give, use 0 for numbers and "" for text.
- Put anything you weren't sure about in warnings.`;

const DEXA_FIELDS = {
  date: t, provider: t, bodyFatPct: n, totalLb: n, fatLb: n, leanLb: n, bmcLb: n, visceralLb: n, bmd: n, boneT: n, boneZ: n,
  regions: { type: "object", additionalProperties: false, required: [...REGION_KEYS], properties: Object.fromEntries(REGION_KEYS.map((k) => [k, n])) },
};
const DEXA_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["scan", "warnings"],
  properties: {
    scan: { type: "object", additionalProperties: false, required: Object.keys(DEXA_FIELDS), properties: DEXA_FIELDS },
    warnings: { type: "array", items: { type: "string" } },
  },
};

const FAKE_DEXA = {
  scan: {
    date: "2026-09-12", provider: "BodySpec", bodyFatPct: 27.1, totalLb: 140.3, fatLb: 38.0, leanLb: 97.2, bmcLb: 5.1, visceralLb: 0.42,
    bmd: 1.198, boneT: 0.7, boneZ: 0.9, regions: { arms: 26.3, legs: 31.2, trunk: 24.4, android: 25.6, gynoid: 34.8, agRatio: 0.74 },
  },
  warnings: ["(demo mode)"],
};

/** The AI's "not given" (0 / "") back to null; T- and Z-scores of exactly 0 are kept only when BMD is there. */
export function dexaFromAi(x: Record<string, any>) {
  const z = (v: unknown) => (v === 0 || v === "" ? null : v);
  const out: Record<string, unknown> = Object.fromEntries(Object.entries(x).filter(([k]) => k !== "regions").map(([k, v]) => [k, z(v)]));
  if (x.bmd) { out.boneT = x.boneT; out.boneZ = x.boneZ; }
  out.regions = x.regions ? Object.fromEntries(Object.entries(x.regions).filter(([, v]) => v)) : null;
  return cleanBodyScan(out);
}

const MEAL_SYSTEM = `You turn a meal (said out loud, typed, or in a photo) into food items with amounts and nutrition estimates,
for a private food log. Split it into separate items ("two eggs, toast with butter" is eggs, toast, butter). For each item give
the amount as said or as it looks ("2 large", "1 slice", "about 1 tbsp"), and estimates for the WHOLE amount: kcal, protein, carbs,
fat and fiber in grams, and folate (mcg DFE), choline (mg), iron (mg), omega-3 EPA+DHA (mg), caffeine (mg) and alcohol (g) where you
can estimate them (use 0 when there is truly none, e.g. no caffeine in eggs). Give a confidence from 0 to 1. When an amount
really matters and you can't tell (cooking oil, dressing, portion of rice), set confidence under 0.6 and ask ONE short question
in "question" (e.g. "About how many tablespoons of olive oil?"). If an item matches one in her library, use its name and its
numbers scaled to the amount. Caffeine matters a lot to her: for coffee, tea, matcha, energy drinks, soda and chocolate, use
the size and the place if given (cafe drip is stronger than home-brewed: about 235 mg for 12 oz and 310 mg for 16 oz at the big
chains; an espresso shot about 75 mg; a 16 oz cold brew about 205 mg), count the shots in espresso drinks, and if the size or the
number of shots really changes the caffeine and you can't tell, set confidence under 0.6 and ask about it. Pick the slot (breakfast, lunch, dinner, snack) if it's clear, else "".`;

const MEAL_ITEM = {
  type: "object",
  additionalProperties: false,
  required: ["name", "amount", "kcal", "proteinG", "carbsG", "fatG", "fiberG", "folateMcg", "cholineMg", "ironMg", "omega3Mg", "caffeineMg", "alcoholG", "confidence", "question"],
  properties: {
    name: { type: "string" }, amount: { type: "string" },
    kcal: { type: "number" }, proteinG: { type: "number" }, carbsG: { type: "number" }, fatG: { type: "number" }, fiberG: { type: "number" },
    folateMcg: { type: "number" }, cholineMg: { type: "number" }, ironMg: { type: "number" }, omega3Mg: { type: "number" },
    caffeineMg: { type: "number" }, alcoholG: { type: "number" },
    confidence: { type: "number" }, question: { type: "string" },
  },
};
const MEAL_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["items", "slot", "warnings"],
  properties: { items: { type: "array", items: MEAL_ITEM }, slot: { type: "string" }, warnings: { type: "array", items: { type: "string" } } },
};

/** A canned read for BLOOM_FAKE_AI=1, so the review screen works without a key. */
const FAKE_MEAL = {
  slot: "breakfast",
  warnings: ["(demo mode)"],
  items: [
    { name: "Egg", amount: "2 large", kcal: 144, proteinG: 12.6, carbsG: 0.8, fatG: 9.6, fiberG: 0, folateMcg: 44, cholineMg: 294, ironMg: 1.7, omega3Mg: 50, caffeineMg: 0, alcoholG: 0, confidence: 0.95, question: "" },
    { name: "Sourdough toast", amount: "1 slice", kcal: 120, proteinG: 4.5, carbsG: 23, fatG: 0.8, fiberG: 1, folateMcg: 60, cholineMg: 8, ironMg: 1.4, omega3Mg: 0, caffeineMg: 0, alcoholG: 0, confidence: 0.85, question: "" },
    { name: "Butter", amount: "about 1 tsp", kcal: 34, proteinG: 0, carbsG: 0, fatG: 3.8, fiberG: 0, folateMcg: 0, cholineMg: 1, ironMg: 0, omega3Mg: 0, caffeineMg: 0, alcoholG: 0, confidence: 0.5, question: "About how much butter: a thin scrape or a tablespoon?" },
    { name: "Avocado", amount: "half", kcal: 120, proteinG: 1.5, carbsG: 6.4, fatG: 11, fiberG: 5, folateMcg: 60, cholineMg: 10, ironMg: 0.4, omega3Mg: 0, caffeineMg: 0, alcoholG: 0, confidence: 0.9, question: "" },
  ],
};

const SUPPLEMENT_SYSTEM = `You read a prenatal vitamin or supplement for a private nutrition log: a photo of the Supplement Facts
panel, the bottle, or just the product name typed out. Return ONE item per product (a prenatal, a DHA softgel, a choline pill...).
name: the product as she'd say it ("Ritual Essential Prenatal"). amount: one daily serving as the label says ("2 capsules").
Numbers are for that whole daily serving, read from the label: folate in mcg DFE (if only folic acid mcg is given, DFE = 1.7 × folic
acid; methylfolate counts 1:1 when listed as DFE), choline mg, iron mg, omega-3 as EPA+DHA mg, protein g, kcal, carbs, fat, fiber
(usually 0). Use 0 for anything the label doesn't list; never guess a nutrient onto a label that doesn't have it. Caffeine and
alcohol are 0. confidence: about 0.95 when read off a clear label; under 0.6 when you only had a product name and are going from
memory, and then ask in "question" for a photo of the label. slot "". warnings: short notes worth knowing, e.g. a label that's
hard to read. Describe; never advise a dose.`;

/** A canned read for BLOOM_FAKE_AI=1. */
const FAKE_SUPPLEMENT = {
  slot: "",
  warnings: ["(demo mode)"],
  items: [
    { name: "Prenatal multivitamin", amount: "2 capsules", kcal: 5, proteinG: 0, carbsG: 0, fatG: 0.5, fiberG: 0, folateMcg: 1000, cholineMg: 55, ironMg: 18, omega3Mg: 0, caffeineMg: 0, alcoholG: 0, confidence: 0.95, question: "" },
    { name: "DHA softgel", amount: "1 softgel", kcal: 10, proteinG: 0, carbsG: 0, fatG: 1, fiberG: 0, folateMcg: 0, cholineMg: 0, ironMg: 0, omega3Mg: 300, caffeineMg: 0, alcoholG: 0, confidence: 0.95, question: "" },
  ],
};

/** Claude's items, held to sane numbers. Nothing is saved: the app shows them for review. */
export function mealFromAi(out: { items: unknown[]; slot: string; warnings: string[] }) {
  const items = (out.items ?? []).map(cleanMealItem).filter((i): i is MealItem => !!i);
  return { items, slot: MEAL_SLOTS.includes(out.slot as never) ? out.slot : null, warnings: out.warnings ?? [] };
}

const DAY_SYSTEM = `She tells you about her day, out loud or typed, for her private health log. Turn it into structured rows she will
check before anything is saved.

- meals: every meal or snack she mentions, each split into items exactly as in a food log: amount as said, and estimates for the
  WHOLE amount (kcal, protein, carbs, fat, fiber in grams; folate mcg DFE, choline mg, iron mg, omega-3 EPA+DHA mg, caffeine mg,
  alcohol g; 0 when truly none). Confidence 0–1; under 0.6 ask ONE short question when an amount really matters. Use her library's
  names and numbers when an item matches. slot is breakfast, lunch, dinner or snack.
- tags: things that might affect how she feels or sleeps. Use these names when they fit: ${TAG_CATALOG.map((d) => d.name + (d.unit ? ` (amount in ${d.unit})` : "")).join(", ")}.
  Also any of her own tags listed below. Make a new short tag (1–3 words) only for something clearly worth tracking. amount 0 when
  not said or not countable. time "HH:MM" (24h) when she says when, else "". A drink with dinner is both an Alcohol tag and a meal item.
  An evening out with friends is Social. A hard conversation, deadline or worry is Stress.
- workouts: exercise she did: type strength, yoga, cardio, hike, walk or other; minutes if said (else 0); a short label; time or "".
- day: flow (none, spotting, light, medium, heavy, or "" if not mentioned), intercourse (true only if she says they had sex),
  cervical_mucus (dry, sticky, creamy, watery, egg_white, or ""), mood (short words like Calm, Anxious, Tired, Happy), symptoms
  (Cramps, Headache, Bloating...), notes (one short line for anything else worth keeping in her words, else "").
- Never record a pregnancy test result; if she mentions one, add a warning asking her to log it with a tap.
- Only what she actually said. Don't invent foods, amounts or feelings. Anything unsure goes in warnings, briefly.`;

const DAY_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["meals", "tags", "workouts", "day", "warnings"],
  properties: {
    meals: { type: "array", items: { type: "object", additionalProperties: false, required: ["slot", "items"], properties: { slot: { type: "string" }, items: { type: "array", items: MEAL_ITEM } } } },
    tags: { type: "array", items: { type: "object", additionalProperties: false, required: ["name", "amount", "time"], properties: { name: { type: "string" }, amount: { type: "number" }, time: { type: "string" } } } },
    workouts: { type: "array", items: { type: "object", additionalProperties: false, required: ["type", "minutes", "label", "time"], properties: { type: { type: "string" }, minutes: { type: "number" }, label: { type: "string" }, time: { type: "string" } } } },
    day: {
      type: "object", additionalProperties: false, required: ["flow", "intercourse", "cervical_mucus", "mood", "symptoms", "notes"],
      properties: {
        flow: { type: "string" }, intercourse: { type: "boolean" }, cervical_mucus: { type: "string" },
        mood: { type: "array", items: { type: "string" } }, symptoms: { type: "array", items: { type: "string" } }, notes: { type: "string" },
      },
    },
    warnings: { type: "array", items: { type: "string" } },
  },
};

/** A canned day for BLOOM_FAKE_AI=1. */
const FAKE_DAY = {
  meals: [
    { slot: "breakfast", items: [FAKE_MEAL.items[0], FAKE_MEAL.items[1]] },
    { slot: "dinner", items: [
      { name: "Salmon", amount: "about 5 oz", kcal: 290, proteinG: 31, carbsG: 0, fatG: 18, fiberG: 0, folateMcg: 35, cholineMg: 125, ironMg: 0.5, omega3Mg: 2000, caffeineMg: 0, alcoholG: 0, confidence: 0.75, question: "" },
      { name: "Red wine", amount: "2 glasses", kcal: 250, proteinG: 0, carbsG: 8, fatG: 0, fiberG: 0, folateMcg: 0, cholineMg: 0, ironMg: 1, omega3Mg: 0, caffeineMg: 0, alcoholG: 28, confidence: 0.85, question: "" },
    ] },
  ],
  tags: [{ name: "Alcohol", amount: 2, time: "19:30" }, { name: "Social", amount: 0, time: "19:00" }, { name: "Stress", amount: 0, time: "" }, { name: "Magnesium", amount: 400, time: "21:30" }],
  workouts: [{ type: "yoga", minutes: 45, label: "Morning yoga", time: "07:00" }],
  day: { flow: "", intercourse: false, cervical_mucus: "", mood: ["Tired"], symptoms: ["Bloating"], notes: "" },
  warnings: ["(demo mode)"],
};

/**
 * POST /api/import-extract {fileName, mediaType, data (base64) | text, source}
 * Fallback for files the built-in parsers don't recognize: PDFs, screenshots, odd CSVs.
 * Returns an ImportBundle for the preview step. Nothing is saved here.
 * With source "scan" (and an optional fallback date), reads an ultrasound report instead → {scan, warnings}.
 * With source "meal" (dictated text or a photo), reads a meal → {items, slot, warnings}; photos aren't kept.
 * With source "supplement" (a label photo or a typed product), reads a prenatal routine the same way.
 */
export default route(async (req: VercelRequest) => {
  method(req, "POST");
  const { fileName, mediaType, data, text, source } = req.body ?? {};
  const content: BetaContentBlockParam[] = [];
  if (typeof text === "string" && text.trim()) {
    content.push({ type: "text", text: `File: ${fileName}\n\n${text.slice(0, MAX_TEXT)}` });
  } else if (typeof data === "string" && mediaType === "application/pdf") {
    content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data } });
  } else if (typeof data === "string" && /^image\/(jpeg|png|webp|gif)$/.test(mediaType)) {
    content.push({ type: "image", source: { type: "base64", media_type: mediaType, data } });
  } else {
    throw new HttpError(400, "Send text, a PDF, or an image.");
  }
  if (source === "meal") {
    const library = (await loadFoods(40)).map((f) => `${f.name} (${f.serving ?? "1 serving"}): ${f.kcal} kcal, ${f.proteinG} g protein`).join("\n");
    const out = fakeAi()
      ? FAKE_MEAL
      : await within(40_000, askJson<{ items: unknown[]; slot: string; warnings: string[] }>({
          system: MEAL_SYSTEM, schema: MEAL_SCHEMA, effort: "medium", maxTokens: 12000,
          content: [...content, { type: "text" as const, text: `Her food library (most used first):\n${library || "(empty)"}\n\nRead this meal.` }],
        }));
    return mealFromAi(out);
  }
  if (source === "supplement") {
    // Her prenatal routine: food data, main account only.
    await requireRole(req, "me");
    const out = fakeAi()
      ? FAKE_SUPPLEMENT
      : await within(40_000, askJson<{ items: unknown[]; slot: string; warnings: string[] }>({
          system: SUPPLEMENT_SYSTEM, schema: MEAL_SCHEMA, effort: "medium", maxTokens: 8000,
          content: [...content, { type: "text" as const, text: "Read this supplement." }],
        }));
    const r = mealFromAi(out);
    return { ...r, slot: null };
  }
  if (source === "day") {
    // The day story: main account only (it reads her food library and tags).
    await requireRole(req, "me");
    const date = typeof req.body?.date === "string" ? req.body.date : "";
    const [library, tags] = await Promise.all([loadFoods(40), loadTags(60)]);
    const mine = [...new Set(tags.map((t) => t.name))].join(", ");
    const out = fakeAi()
      ? FAKE_DAY
      : await within(55_000, askJson<Record<string, unknown>>({
          system: DAY_SYSTEM, schema: DAY_SCHEMA, effort: "high", maxTokens: 24000,
          content: [...content, { type: "text" as const, text: `Date: ${date}\nHer own tags: ${mine || "(none yet)"}\nHer food library (most used first):\n${library.map((f) => `${f.name} (${f.serving ?? "1 serving"}): ${f.kcal} kcal, ${f.proteinG} g protein`).join("\n") || "(empty)"}\n\nRead her day.` }],
        }));
    const east = Number(req.headers["x-bloom-offset"]);
    return cleanDayEntry({ ...out, date }, Number.isInteger(east) ? east : null);
  }
  if (source === "labs") {
    // A lab report: copy every result onto its own line in a fixed format the app parses itself, so the
    // only AI step is transcription (the most reliable one). She reviews every row before anything is saved.
    if (fakeAi()) return { text: "Date: 2025-03-10\nProgesterone | 0.5 | ng/mL |  | \nEstradiol | 88 | pg/mL |  | \nTSH | 2.0 | uIU/mL | 0.45-4.5 | \nhCG | Pending |  |  | " };
    const out = await within(55_000, askText({
      system: LAB_TRANSCRIBE_SYSTEM,
      content: [...content, { type: "text" as const, text: "Transcribe every result in this lab report." }],
      maxTokens: 8000,
    }));
    return { text: out };
  }
  if (source === "dexa") {
    // A DEXA report: one scan for the review form. Nothing is saved until she taps save.
    const out = fakeAi()
      ? FAKE_DEXA
      : await within(50_000, askJson<{ scan: Record<string, unknown>; warnings: string[] }>({
          system: DEXA_SYSTEM, schema: DEXA_SCHEMA, effort: "high", maxTokens: 12000,
          content: [...content, { type: "text" as const, text: "This is a DEXA body composition report. Copy the latest scan's results." }],
        }));
    return { scan: dexaFromAi(out.scan), warnings: out.warnings };
  }
  if (source === "scan") {
    // An ultrasound report: return one scan for the form to show before anything is saved.
    const date = typeof req.body?.date === "string" ? req.body.date : "";
    const ask = (text: string) => [...content, { type: "text" as const, text }];
    return readScanReport(
      date,
      () => fakeAi()
        ? Promise.resolve(FAKE_SCAN)
        : within(28_000, askJson<{ scan: Record<string, unknown>; warnings: string[] }>({
            system: SCAN_SYSTEM, schema: SCAN_SCHEMA, effort: "high", maxTokens: 16000,
            content: ask(`This is an ultrasound report.${date ? ` If no exam date is shown, the scan was on ${date}.` : ""} Copy the results.`),
          })),
      () => within(25_000, askText({ system: TRANSCRIBE_SYSTEM, content: ask("Transcribe this ultrasound report."), maxTokens: 3000 })),
    );
  }
  content.push({ type: "text", text: `This came from ${source || "a fertility app"}. Extract every dated record.` });

  const out: ImportBundle = fakeAi()
    ? { dayLogs: [{ date: "2026-08-03", flow: "medium" }], lhTests: [{ date: "2026-08-15", ratio: 1.1, level: "peak" }], warnings: ["(demo mode)"] }
    : await askJson<ImportBundle>({ system: SYSTEM, schema: SCHEMA, content, effort: "high", maxTokens: 64000 });

  // Re-derive levels from ratios so the scale is consistent with Bloom's own bands.
  out.lhTests = out.lhTests.map((t) => {
    const ratio = normalizeRatio(t.ratio);
    return { ...t, ratio, level: ratio !== null ? levelForRatio(ratio) : t.level, source: source || "import" };
  });
  out.dayLogs = out.dayLogs.map((d) => ({ ...d, source: source || "import" }));
  return out;
}, { roles: ["me"] });
