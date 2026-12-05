import { addDays } from "./dates.js";
import { dailyWeights, movingAverage, type WeightEntry } from "./body.js";
import { foodKey, type Meal } from "./food.js";
import { tagDef, type Tag } from "./tags.js";
import type { Workout } from "./workouts.js";

/**
 * Patterns: how the things she logs (tags, foods, workouts, and pairs of tags) line up with how she
 * sleeps and recovers the next night, and with her next-morning weight. Pure functions; the app
 * runs them on her own data.
 *
 * The method, kept simple enough to trust:
 *  - Each "thing" is compared on days she was logging that kind of thing: days with it vs. days without.
 *  - Outcomes are the next night (Oura dates a night by the morning it ends, so day d → wearable row d+1)
 *    and the next morning's weigh-in compared with the 7-day average up to the day before.
 *  - The cycle moves sleep, HRV, resting heart rate and water weight on its own, so every value is first
 *    compared with her average for that cycle phase. A luteal-heavy month can't pass for "wine is bad".
 *  - A pattern shows only with at least 4 days with and 6 without, a difference of at least two standard
 *    errors, and a difference big enough to notice. It's a pattern in her data, never proof of a cause.
 */

export type OutcomeKey = "sleep" | "hrv" | "rhr" | "weight";

export const OUTCOMES: Record<OutcomeKey, { label: string; unit: string; higherIsBetter: boolean | null; minEffect: number; digits: number }> = {
  sleep: { label: "sleep score", unit: "points", higherIsBetter: true, minEffect: 3, digits: 0 },
  hrv: { label: "HRV", unit: "ms", higherIsBetter: true, minEffect: 3, digits: 0 },
  rhr: { label: "resting heart rate", unit: "bpm", higherIsBetter: false, minEffect: 1.5, digits: 1 },
  // Overnight weight swings are mostly water (salt, carbs, alcohol, the cycle): neither good nor bad.
  weight: { label: "next-morning weight", unit: "lb", higherIsBetter: null, minEffect: 0.4, digits: 1 },
};

export const MIN_WITH = 4;
export const MIN_WITHOUT = 6;
const MIN_T = 2;

export interface Night { date: string; sleepScore?: number | null; hrv?: number | null; rhr?: number | null }

export interface InsightInputs {
  from: string;
  to: string;
  tags: Tag[];
  meals: Meal[];
  workouts: Workout[];
  nights: Night[];
  /** Left out in pregnancy (weight is meant to go up). */
  weights: WeightEntry[];
  /** The cycle phase group for a day ("menstrual", "follicular", "fertile", "luteal"...), or null if unknown. */
  phaseOf: (date: string) => string | null;
}

export interface Pattern {
  /** e.g. "tag:Alcohol", "food:salmon", "workout:yoga", "pair:Alcohol+Social". */
  key: string;
  label: string;
  kind: "tag" | "food" | "workout" | "pair";
  outcome: OutcomeKey;
  /** With minus without, in the outcome's unit, after the cycle adjustment. */
  diff: number;
  nWith: number;
  nWithout: number;
  /** diff / standard error. */
  strength: number;
  /** true better, false worse, null neither (weight). */
  good: boolean | null;
  /**
   * Another tag that's on most of the same days and shows the same thing more strongly: this one may
   * just be riding along with it (dinners out are often the nights with wine).
   */
  alongside?: string;
  /** Each day's value against her usual for that cycle phase (0 = usual), with and without: for the dot chart. */
  values?: { with: number[]; without: number[] };
}

export interface Tracking {
  key: string;
  label: string;
  kind: Pattern["kind"];
  days: number;
  /** Days still needed before it can show a pattern (0 when it has enough). */
  needed: number;
}

/** Day → the things logged that day, per family, plus which days each family was being logged at all. */
export function featureDays(inp: Pick<InsightInputs, "from" | "to" | "tags" | "meals" | "workouts">) {
  const has = new Map<string, Set<string>>();
  const add = (d: string, k: string) => {
    if (d < inp.from || d > inp.to) return;
    if (!has.has(k)) has.set(k, new Set());
    has.get(k)!.add(d);
  };
  const tagDays = new Set<string>(), foodDays = new Set<string>(), allDays = new Set<string>();
  for (let d = inp.from; d <= inp.to; d = addDays(d, 1)) allDays.add(d);
  const byDay = new Map<string, Set<string>>();
  for (const t of inp.tags) {
    if (t.date < inp.from || t.date > inp.to) continue;
    tagDays.add(t.date);
    add(t.date, `tag:${t.name}`);
    if (!byDay.has(t.date)) byDay.set(t.date, new Set());
    byDay.get(t.date)!.add(t.name);
  }
  for (const [d, names] of byDay) {
    const list = [...names].sort();
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) add(d, `pair:${list[i]}+${list[j]}`);
  }
  const foodName = new Map<string, string>();
  for (const m of inp.meals) {
    if (m.date < inp.from || m.date > inp.to) continue;
    foodDays.add(m.date);
    for (const i of m.items) {
      const k = foodKey(i.name);
      if (!k) continue;
      if (!foodName.has(k)) foodName.set(k, i.name);
      add(m.date, `food:${k}`);
    }
  }
  // Workouts sync on their own, so every day counts as a "logging" day for them.
  for (const w of inp.workouts) add(w.date, `workout:${w.type}`);
  return { has, tagDays, foodDays, allDays, foodName };
}

const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
const variance = (xs: number[]) => {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1);
};

/** Outcome values keyed by the day the thing happened (so the night after, and the morning after). */
export function outcomeByDay(nights: Night[], weights: WeightEntry[]): Record<OutcomeKey, Map<string, number>> {
  const out: Record<OutcomeKey, Map<string, number>> = { sleep: new Map(), hrv: new Map(), rhr: new Map(), weight: new Map() };
  for (const n of nights) {
    const d = addDays(n.date, -1);
    if (typeof n.sleepScore === "number") out.sleep.set(d, n.sleepScore);
    if (typeof n.hrv === "number") out.hrv.set(d, Number(n.hrv));
    if (typeof n.rhr === "number") out.rhr.set(d, n.rhr);
  }
  const days = dailyWeights(weights);
  for (const w of days) {
    const d = addDays(w.date, -1);
    const avg = movingAverage(days.filter((x) => x.date <= d), d, 3);
    if (avg !== null) out.weight.set(d, Math.round((w.lb - avg) * 10) / 10);
  }
  return out;
}

/** Each value minus her average for that cycle phase (over the same days), so the cycle isn't read as a cause. */
function phaseAdjusted(values: Map<string, number>, days: Iterable<string>, phaseOf: (d: string) => string | null): Map<string, number> {
  const groups = new Map<string, number[]>();
  const keyOf = (d: string) => phaseOf(d) ?? "?";
  for (const d of days) {
    const v = values.get(d);
    if (v === undefined) continue;
    const k = keyOf(d);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(v);
  }
  const means = new Map([...groups].map(([k, xs]) => [k, mean(xs)]));
  const out = new Map<string, number>();
  for (const d of days) {
    const v = values.get(d);
    if (v !== undefined) out.set(d, v - means.get(keyOf(d))!);
  }
  return out;
}

export function labelFor(key: string, foodName?: Map<string, string>): { label: string; kind: Pattern["kind"] } {
  const [kind, rest] = [key.slice(0, key.indexOf(":")), key.slice(key.indexOf(":") + 1)] as [Pattern["kind"], string];
  if (kind === "food") return { kind, label: foodName?.get(rest) ?? rest };
  if (kind === "workout") return { kind, label: rest === "strength" ? "Strength training" : rest[0].toUpperCase() + rest.slice(1) };
  if (kind === "pair") return { kind, label: rest.split("+").join(" + ") };
  return { kind, label: rest };
}

/**
 * Every pattern that clears the bar, strongest first, and what's still being tracked (with how many
 * more days each needs). A pair shows only when it's clearly more than either tag alone.
 */
export function findPatterns(inp: InsightInputs): { patterns: Pattern[]; tracking: Tracking[] } {
  const { has, tagDays, foodDays, allDays, foodName } = featureDays(inp);
  const outcomes = outcomeByDay(inp.nights, inp.weights);
  const patterns: Pattern[] = [];
  const tracking: Tracking[] = [];
  const adjusted = new Map<string, Map<string, number>>();
  const adj = (o: OutcomeKey, base: Set<string>, tag: string) => {
    const k = `${o}|${tag}`;
    if (!adjusted.has(k)) adjusted.set(k, phaseAdjusted(outcomes[o], base, inp.phaseOf));
    return adjusted.get(k)!;
  };
  for (const [key, days] of has) {
    const { label, kind } = labelFor(key, foodName);
    const base = kind === "food" ? foodDays : kind === "workout" ? allDays : tagDays;
    const baseName = kind === "food" ? "food" : kind === "workout" ? "all" : "tag";
    if (kind !== "pair") tracking.push({ key, label, kind, days: days.size, needed: Math.max(0, MIN_WITH - days.size) });
    if (days.size < MIN_WITH) continue;
    for (const o of Object.keys(OUTCOMES) as OutcomeKey[]) {
      const values = adj(o, base, baseName);
      const w: number[] = [], wo: number[] = [];
      for (const d of base) {
        const v = values.get(d);
        if (v === undefined) continue;
        (days.has(d) ? w : wo).push(v);
      }
      if (w.length < MIN_WITH || wo.length < MIN_WITHOUT) continue;
      const diff = mean(w) - mean(wo);
      const se = Math.sqrt(variance(w) / w.length + variance(wo) / wo.length);
      const strength = se > 0 ? diff / se : 0;
      const def = OUTCOMES[o];
      if (Math.abs(diff) < def.minEffect || Math.abs(strength) < MIN_T) continue;
      const good = def.higherIsBetter === null ? null : (diff > 0) === def.higherIsBetter;
      const r1 = (v: number) => Math.round(v * 10) / 10;
      patterns.push({ key, label, kind, outcome: o, diff: r1(diff), nWith: w.length, nWithout: wo.length, strength: r1(strength), good, values: { with: w.map(r1), without: wo.map(r1) } });
    }
  }
  // Pairs: keep one only when it beats both of its tags alone on the same outcome by a clear margin.
  const single = (name: string, o: OutcomeKey) => patterns.find((p) => p.key === `tag:${name}` && p.outcome === o)?.diff ?? 0;
  const kept = patterns.filter((p) => {
    if (p.kind !== "pair") return true;
    const [a, b] = p.key.slice(5).split("+");
    const best = Math.max(Math.abs(single(a, p.outcome)), Math.abs(single(b, p.outcome)));
    return Math.abs(p.diff) >= best + OUTCOMES[p.outcome].minEffect;
  });
  // Riding along: a tag mostly on the same days as a tag with a stronger, same-direction pattern.
  for (const p of kept) {
    if (p.kind !== "tag") continue;
    const mine = has.get(p.key)!;
    for (const q of kept) {
      if (q === p || q.kind !== "tag" || q.outcome !== p.outcome || Math.sign(q.diff) !== Math.sign(p.diff) || Math.abs(q.strength) <= Math.abs(p.strength)) continue;
      const theirs = has.get(q.key)!;
      const shared = [...mine].filter((d) => theirs.has(d)).length;
      if (shared / mine.size >= 0.5) {
        p.alongside = q.label;
        break;
      }
    }
  }
  kept.sort((a, b) => Math.abs(b.strength) - Math.abs(a.strength));
  tracking.sort((a, b) => b.days - a.days || a.label.localeCompare(b.label));
  return { patterns: kept, tracking };
}

/**
 * The headline for the strongest pattern, in three parts so the amount can be set in italics:
 * "On days with alcohol, your sleep score the next night runs" · "9 points lower" · ".". Never a cause.
 */
export function plateLine(p: Pattern): { lead: string; em: string; tail: string } {
  const o = OUTCOMES[p.outcome];
  const amt = Math.abs(p.diff).toFixed(o.digits);
  const unit = p.outcome === "sleep" ? (amt === "1" ? "point" : "points") : o.unit;
  const what = p.kind === "pair" ? `${p.label.toLowerCase().replace(" + ", " and ")} together` : p.label.toLowerCase();
  const subject = p.outcome === "weight" ? "your next-morning weight runs" : `your ${o.label} the next night runs`;
  return {
    lead: `On days with ${what}, ${subject}`,
    em: `${amt} ${unit} ${p.diff > 0 ? "higher" : "lower"}`,
    tail: p.outcome === "weight" && p.diff > 0 ? ", mostly water." : ".",
  };
}

/** One plain sentence for a pattern: what, how much, on how many days. Never a cause, never a verdict. */
export function patternLine(p: Pattern): string {
  const o = OUTCOMES[p.outcome];
  const amt = Math.abs(p.diff).toFixed(o.digits);
  const unit = p.outcome === "sleep" ? (amt === "1" ? "point" : "points") : o.unit;
  const what = p.kind === "food" ? `you eat ${p.label.toLowerCase()}`
    : p.kind === "workout" ? `you do ${p.label.toLowerCase()}`
    : p.kind === "pair" ? `${p.label.toLowerCase()} happen on the same day`
    : tagPhrase(p.label);
  const dir = p.outcome === "weight" ? (p.diff > 0 ? "higher than your trend (usually water)" : "lower than your trend")
    : p.diff > 0 ? "higher" : "lower";
  const subject = p.outcome === "weight" ? "your next-morning weight runs" : `your ${o.label} the next night runs`;
  return `When ${what}, ${subject} ${amt} ${unit} ${dir} (${p.nWith} days vs ${p.nWithout}).`;
}

function tagPhrase(name: string): string {
  const d = tagDef(name);
  switch (d?.name) {
    case "Alcohol": return "you have a drink";
    case "Caffeine late": return "you have caffeine late";
    case "Late meal": return "you eat late";
    case "Stress": return "it's a stressful day";
    case "Social": return "you're out with people";
    case "Meditation": return "you meditate";
    case "Journaling": return "you journal";
    case "Travel": return "you travel";
    case "Sick": return "you're sick";
    case "Screens late": return "you're on screens late";
    case "Sun outside": return "you get outside in the sun";
    case "Nap": return "you nap";
    case "Magnesium": case "Beam": case "Melatonin": return `you take ${name.toLowerCase() === "beam" ? "Beam" : name.toLowerCase()}`;
    case "Sauna": return "you sauna";
    case "Therapy": return "you have therapy";
  }
  return `you log "${name}"`;
}
