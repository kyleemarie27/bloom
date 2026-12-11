import type { WeightMode } from "./goals.js";
import type { Phase } from "./cycle.js";

/**
 * Food logging (docs/PRD.md → M3). Pure functions, shared by the app and the API.
 *
 * A meal is a list of items. Each item carries its own numbers (Claude's estimate or your library's),
 * so a meal's totals are just the sum. Nothing here judges a day: the day view compares what was
 * eaten with the day's range from shared/targets.ts, and the wording stays plain (no red, no "over").
 */

export type MealSlot = "breakfast" | "lunch" | "dinner" | "snack";
export const MEAL_SLOTS: MealSlot[] = ["breakfast", "lunch", "dinner", "snack"];
export const SLOT_LABEL: Record<MealSlot, string> = { breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner", snack: "Snack" };

/** The goal-1 nutrients (plus caffeine and alcohol), per item and per day. */
export interface Micros {
  folateMcg?: number | null;
  cholineMg?: number | null;
  ironMg?: number | null;
  /** EPA + DHA. */
  omega3Mg?: number | null;
  caffeineMg?: number | null;
  alcoholG?: number | null;
}
export const MICRO_KEYS = ["folateMcg", "cholineMg", "ironMg", "omega3Mg", "caffeineMg", "alcoholG"] as const;
export type MicroKey = (typeof MICRO_KEYS)[number];

export interface MealItem {
  name: string;
  /** As said or seen, e.g. "2 large", "1 slice", "about 2 tbsp". */
  amount: string | null;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  fiberG: number;
  micros: Micros;
  /** 0..1, how sure the estimate is. Below 0.6 the review asks `question`. */
  confidence: number | null;
  question?: string | null;
  /** Library food this came from, if any. */
  foodId?: number | null;
}

export interface Meal {
  id?: number;
  date: string;
  slot: MealSlot;
  items: MealItem[];
  /** "say", "snap", "tap" (combo or library), "voice" (the day story), "prenatal" (the prenatal tap), or "manual". */
  source: string;
  transcript?: string | null;
  /** The lowest item confidence, for the list. */
  confidence?: number | null;
  createdAt?: string;
}

export interface Food {
  id?: number;
  name: string;
  /** The serving the numbers are for, e.g. "1 large egg". */
  serving: string | null;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  fiberG: number;
  micros: Micros;
  uses: number;
  source?: string;
}

export interface Combo {
  id?: number;
  name: string;
  slot: MealSlot | null;
  items: MealItem[];
  uses: number;
}

export const LOW_CONFIDENCE = 0.6;

const n = (v: unknown, hi: number, digits = 0): number => {
  const x = typeof v === "string" ? Number(v.replace(/[^\d.]/g, "")) : Number(v);
  if (!Number.isFinite(x) || x < 0) return 0;
  const f = 10 ** digits;
  return Math.round(Math.min(hi, x) * f) / f;
};
const opt = (v: unknown, hi: number, digits = 0): number | null => (v === null || v === undefined || v === "" ? null : n(v, hi, digits));
const text = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

/** Validate one item from the client or from Claude: names trimmed, numbers clamped to sane ranges. */
export function cleanMealItem(x: any): MealItem | null {
  const name = text(x?.name, 80);
  if (!name) return null;
  const m = x?.micros ?? x;
  const conf = x?.confidence === null || x?.confidence === undefined ? null : Math.max(0, Math.min(1, Number(x.confidence) || 0));
  return {
    name,
    amount: text(x?.amount, 40),
    kcal: n(x?.kcal, 3000),
    proteinG: n(x?.proteinG, 300, 1),
    carbsG: n(x?.carbsG, 500, 1),
    fatG: n(x?.fatG, 300, 1),
    fiberG: n(x?.fiberG, 100, 1),
    micros: {
      folateMcg: opt(m?.folateMcg, 5000),
      cholineMg: opt(m?.cholineMg, 3000),
      ironMg: opt(m?.ironMg, 100, 1),
      omega3Mg: opt(m?.omega3Mg, 10000),
      caffeineMg: opt(m?.caffeineMg, 1000),
      alcoholG: opt(m?.alcoholG, 200, 1),
    },
    confidence: conf,
    question: conf !== null && conf < LOW_CONFIDENCE ? text(x?.question, 140) : null,
    foodId: Number.isInteger(x?.foodId) ? x.foodId : null,
  };
}

export function cleanMeal(x: any): Meal | null {
  if (!x || typeof x.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(x.date)) return null;
  const items = (Array.isArray(x.items) ? x.items : []).slice(0, 40).map(cleanMealItem).filter((i: MealItem | null): i is MealItem => !!i);
  if (!items.length) return null;
  const confs = items.map((i: MealItem) => i.confidence).filter((c: number | null): c is number => c !== null);
  return {
    date: x.date,
    slot: MEAL_SLOTS.includes(x.slot) ? x.slot : slotFor(new Date()),
    items,
    source: ["say", "snap", "tap", "manual", "voice", "prenatal"].includes(x.source) ? x.source : "manual",
    transcript: text(x.transcript, 1000),
    confidence: confs.length ? Math.min(...confs) : null,
  };
}

/** A sensible default slot from the time of day. */
export function slotFor(d: Date): MealSlot {
  const h = d.getHours();
  return h < 10 ? "breakfast" : h < 14 ? "lunch" : h >= 17 && h < 21 ? "dinner" : "snack";
}

export interface Totals {
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  fiberG: number;
  micros: Required<{ [K in MicroKey]: number }>;
  /** Micro keys at least one item had a number for (the rest are unknown, not zero). */
  known: MicroKey[];
}

export function totals(items: MealItem[]): Totals {
  const t: Totals = {
    kcal: 0, proteinG: 0, carbsG: 0, fatG: 0, fiberG: 0,
    micros: { folateMcg: 0, cholineMg: 0, ironMg: 0, omega3Mg: 0, caffeineMg: 0, alcoholG: 0 }, known: [],
  };
  const known = new Set<MicroKey>();
  for (const i of items) {
    t.kcal += i.kcal;
    t.proteinG += i.proteinG;
    t.carbsG += i.carbsG;
    t.fatG += i.fatG;
    t.fiberG += i.fiberG;
    for (const k of MICRO_KEYS) {
      const v = i.micros[k];
      if (v !== null && v !== undefined) {
        t.micros[k] += v;
        known.add(k);
      }
    }
  }
  const r1 = (v: number) => Math.round(v * 10) / 10;
  return {
    kcal: Math.round(t.kcal), proteinG: r1(t.proteinG), carbsG: r1(t.carbsG), fatG: r1(t.fatG), fiberG: r1(t.fiberG),
    micros: Object.fromEntries(MICRO_KEYS.map((k) => [k, r1(t.micros[k])])) as Totals["micros"],
    known: MICRO_KEYS.filter((k) => known.has(k)),
  };
}

export const dayItems = (meals: Meal[], date: string) => meals.filter((m) => m.date === date).flatMap((m) => m.items);

/** Calories eaten per day, for the learned-burn estimate. */
export function intakeByDay(meals: Meal[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const m of meals) out.set(m.date, (out.get(m.date) ?? 0) + m.items.reduce((s, i) => s + i.kcal, 0));
  return out;
}

/** The library key for a food name: lowercase, plain words, so "Eggs" and "egg " meet. */
export const foodKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\bs\b|(?<=[a-z]{3})s\b/g, "").replace(/\s+/g, " ").trim();

/** Your most-logged foods first (ties: most recent), for the Tap it list. */
export const topFoods = (foods: Food[], k = 10) => [...foods].sort((a, b) => b.uses - a.uses || (b.id ?? 0) - (a.id ?? 0)).slice(0, k);

/** A library food as an item to log (one serving). */
export const itemFromFood = (f: Food): MealItem => ({
  name: f.name, amount: f.serving, kcal: f.kcal, proteinG: f.proteinG, carbsG: f.carbsG, fatG: f.fatG, fiberG: f.fiberG,
  micros: { ...f.micros }, confidence: null, question: null, foodId: f.id ?? null,
});

/** Scale an item's numbers, e.g. two servings instead of one. */
export function scaleItem(i: MealItem, factor: number): MealItem {
  const f = Math.max(0, factor);
  const s = (v: number, d = 1) => Math.round(v * f * 10 ** d) / 10 ** d;
  return {
    ...i, kcal: s(i.kcal, 0), proteinG: s(i.proteinG), carbsG: s(i.carbsG), fatG: s(i.fatG), fiberG: s(i.fiberG),
    micros: Object.fromEntries(MICRO_KEYS.map((k) => [k, i.micros[k] == null ? null : s(i.micros[k]!)])) as Micros,
  };
}

/** Daily fiber to reach: 25 g, 28 g in pregnancy (common US guidance). */
export const fiberTargetG = (pregnant: boolean) => (pregnant ? 28 : 25);

/**
 * The goal-1 nutrients, with typical daily amounts for the situation. These are reference points
 * ("typical", "good to know"), never orders: a prenatal vitamin covers most of the folate, for example.
 */
export interface NutrientRef {
  key: MicroKey | "fiberG";
  label: string;
  unit: string;
  /** A typical daily amount to reach, or for caffeine and alcohol, a limit to stay under. */
  amount: number;
  kind: "reach" | "limit";
  note: string;
}

export function nutrientRefs(mode: WeightMode, phase: Phase, waitList: string[] = []): NutrientRef[] {
  const pregnant = mode === "pregnancy";
  const afterOvulation = phase.startsWith("tww") || phase === "late" || phase === "ovulation";
  const noAlcohol = pregnant || (afterOvulation && waitList.some((w) => /alcohol/i.test(w)));
  const refs: NutrientRef[] = [
    { key: "folateMcg", label: "Folate", unit: "mcg", amount: pregnant ? 600 : 400, kind: "reach", note: "Your prenatal covers most of this; leafy greens, beans and lentils add the rest." },
    { key: "cholineMg", label: "Choline", unit: "mg", amount: pregnant ? 450 : 425, kind: "reach", note: "Most prenatals have little. Eggs are the easy source (about 150 mg each)." },
    { key: "ironMg", label: "Iron", unit: "mg", amount: pregnant ? 27 : 18, kind: "reach", note: "Red meat, lentils and spinach; vitamin C alongside helps it absorb." },
    { key: "omega3Mg", label: "Omega-3 (EPA + DHA)", unit: "mg", amount: pregnant ? 300 : 250, kind: "reach", note: "Salmon, sardines, or a fish-oil or algae supplement." },
    { key: "fiberG", label: "Fiber", unit: "g", amount: fiberTargetG(pregnant), kind: "reach", note: "Beans, berries, oats, vegetables." },
    { key: "caffeineMg", label: "Caffeine", unit: "mg", amount: 200, kind: "limit", note: "200 mg a day is the usual limit when trying or pregnant (about one 12 oz coffee)." },
    {
      key: "alcoholG", label: "Alcohol", unit: "g", amount: noAlcohol ? 0 : 14, kind: "limit",
      note: noAlcohol ? (pregnant ? "None in pregnancy." : "None from ovulation to test day (your wait list).") : "Up to one drink (14 g) before ovulation, if any.",
    },
  ];
  // Lean toward what matters this phase (docs/PRD.md → Daily mode table).
  const first: NutrientRef["key"][] = pregnant ? ["folateMcg", "cholineMg", "ironMg", "omega3Mg"]
    : mode === "deficit" || phase === "menstrual" ? ["ironMg", "fiberG"]
    : afterOvulation ? ["folateMcg", "cholineMg", "alcoholG"]
    : [];
  return [...refs].sort((a, b) => rankOf(first, a.key) - rankOf(first, b.key));
}
const rankOf = (first: string[], k: string) => (first.includes(k) ? first.indexOf(k) : 99);

/** What the phase leans toward, one line. */
export function phaseLean(mode: WeightMode, phase: Phase, firstCycleAfterLoss = false): string {
  if (mode === "pregnancy") return "Prenatal nutrition: folate, choline, iron, DHA, and enough to eat.";
  if (firstCycleAfterLoss) return "Recovery: enough to eat, with iron to replace what was lost.";
  if (phase === "menstrual") return "Leaning toward protein, iron (replacing period losses) and fiber.";
  if (phase === "follicular") return "Leaning toward protein, iron and fiber.";
  if (phase === "fertile" || phase === "ovulation") return "Steady eating, no new restrictions.";
  if (phase.startsWith("tww") || phase === "late") return "Leaning toward folate and choline, and no alcohol.";
  return "Steady, varied eating.";
}

/** The pregnancy nutrients on Today's Nourish ring, with typical daily amounts. Protein uses the pregnancy RDA. */
export const NOURISH: { key: MicroKey | "proteinG"; label: string; short: string; unit: string; amount: number }[] = [
  { key: "folateMcg", label: "Folate", short: "Folate", unit: "mcg", amount: 600 },
  { key: "cholineMg", label: "Choline", short: "Choline", unit: "mg", amount: 450 },
  { key: "ironMg", label: "Iron", short: "Iron", unit: "mg", amount: 27 },
  { key: "omega3Mg", label: "DHA and omega-3", short: "DHA", unit: "mg", amount: 300 },
  { key: "proteinG", label: "Protein", short: "Protein", unit: "g", amount: 71 },
];

export interface NourishRow { key: string; label: string; short: string; unit: string; amount: number; have: number; pct: number }

/**
 * How far today's food (the prenatal included, once it's logged as food) goes toward each
 * pregnancy nutrient, and the one to watch: the lowest share. Never "over", never a red number.
 */
export function nourish(items: MealItem[]): { rows: NourishRow[]; watch: NourishRow | null; any: boolean } {
  const t = totals(items);
  const rows = NOURISH.map((n) => {
    const have = n.key === "proteinG" ? t.proteinG : t.micros[n.key];
    return { ...n, have, pct: Math.min(1, have / n.amount) };
  });
  const short = rows.filter((r) => r.pct < 1).sort((a, b) => a.pct - b.pct);
  return { rows, watch: short[0] ?? null, any: items.length > 0 };
}

/**
 * Her prenatal routine, as private combos: one for the morning (or the whole routine), and one for the
 * evening when she splits it. One item per product.
 */
export const PRENATAL_COMBO = "Prenatal routine";
export const PRENATAL_COMBO_PM = "Prenatal routine (evening)";

export const prenatalRoutine = (combos: Combo[]) => combos.find((c) => c.name === PRENATAL_COMBO) ?? null;

/** Morning and evening parts; `split` when both exist (then Today shows two taps). */
export function prenatalParts(combos: Combo[]) {
  const am = prenatalRoutine(combos);
  const pm = combos.find((c) => c.name === PRENATAL_COMBO_PM) ?? null;
  return { am, pm, split: !!am && !!pm };
}

/** Which part a tap is for: the whole routine, or the morning or evening half of a split one. */
export type PrenatalPart = "all" | "am" | "pm";
const PART_SLOT: Record<"am" | "pm", MealSlot> = { am: "breakfast", pm: "dinner" };
const isPart = (m: Meal, part: PrenatalPart) => part === "all" || (part === "pm" ? m.slot === "dinner" : m.slot !== "dinner");

/**
 * What tapping "Took my prenatal" does to the food log. On: log the routine as one entry for the day
 * (source "prenatal"), unless that part is already there. Off: remove that part's prenatal entries.
 * A split routine logs the morning part at breakfast and the evening part at dinner, which is how
 * the two are told apart. Without a routine it changes nothing in the food log.
 */
export function prenatalChange(meals: Meal[], date: string, on: boolean, routine: Combo | null, slot: MealSlot = "breakfast", part: PrenatalPart = "all"): { add: Meal | null; remove: number[] } {
  const logged = meals.filter((m) => m.date === date && m.source === "prenatal" && isPart(m, part));
  if (!on) return { add: null, remove: logged.map((m) => m.id).filter((id): id is number => typeof id === "number") };
  if (logged.length || !routine?.items.length) return { add: null, remove: [] };
  return { add: { date, slot: part === "all" ? slot : PART_SLOT[part], items: routine.items, source: "prenatal" }, remove: [] };
}
