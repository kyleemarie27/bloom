import { addDays, diffDays } from "./dates.js";
import { CAFFEINE_LIMIT_MG, caffeineWeek } from "./caffeine.js";
import { dayItems, foodKey, nourish, totals, type Meal } from "./food.js";
import type { WearableDay } from "./wearable.js";
import { WORKOUT_LABEL, type Workout } from "./workouts.js";

/**
 * The daily read: one short, new thing a day. Code decides which formats are on offer, remembers what
 * has been covered and works out every number about her; Claude picks the best idea and writes it.
 * Pure functions, tested in tests/dailyRead.test.ts.
 */
export type ReadFormat = "data" | "study" | "myth" | "plate" | "world" | "coming" | "experiment" | "followup";
export const READ_FORMATS: Record<ReadFormat, { label: string; brief: string }> = {
  data: { label: "Your data", brief: "One thing worth noticing in dataNotes, and one thing to do with it. Use only the numbers given there. It's a pattern, never proof of a cause." },
  study: { label: "One study", brief: "One surprising research finding for this stage: what was asked, what was found, and how solid it is. Only a finding you are sure of. Leave out the author, journal, year or sample size unless certain; never make one up." },
  myth: { label: "Myth or real", brief: "One specific claim people really repeat at this stage, a clear verdict in the first line, and the reason." },
  plate: { label: "Tonight's plate", brief: "One specific meal that sounds good, with 3 to 5 ingredients and rough amounts, chosen for what has been running low in dataNotes if given. Pregnancy-safe." },
  world: { label: "Around the world", brief: "One well-documented custom, food or way of caring for pregnant women in a named place, told concretely and with respect. Nothing you aren't sure of, and say so if it isn't safe to copy." },
  coming: { label: "Coming up", brief: "Her next appointment (in the context): one thing most people don't know going in, and the one question most worth asking." },
  experiment: { label: "Tiny experiment", brief: "One small, safe habit to try for 3 days (timing, light, food order, a short walk, a wind-down) and what to notice. Never a supplement, a medicine, fasting, or cutting out a food group. Put the habit in one line in \"experiment\"." },
  followup: { label: "How did it go?", brief: "Three days ago the read suggested the experiment in experimentToCheck. Ask how it went, say how to tell whether it did anything, and whether it's worth keeping. Don't assume she did it." },
};

/** What an earlier read said, kept so later ones don't repeat it. */
export interface PastRead { date: string; format: ReadFormat | null; title: string; covered: string[]; experiment?: string | null }

export interface DailyRead {
  format: ReadFormat;
  title: string;
  /** The whole read: 80 to 120 words. */
  body: string;
  /** More, for "Go deeper". */
  deeper: string;
  /** The separate facts it used, for the memory. */
  covered: string[];
  experiment?: string;
}

const RECENT_DAYS = 3;
export const FORMATS_OFFERED = 3;

/**
 * The formats on offer for a day: whatever has gone unused longest, never one from the last 3 days.
 * An experiment comes back 3 days later on its own, and a visit in the next 3 days goes first.
 */
export function formatsFor(date: string, past: PastRead[], has: { data: boolean; visitInDays: number | null }): ReadFormat[] {
  const before = past.filter((p) => p.date < date);
  const last = (f: ReadFormat) => before.filter((p) => p.format === f).map((p) => p.date).sort().at(-1) ?? "";
  if (experimentToCheck(date, past)) return ["followup"];
  const fresh = (f: ReadFormat) => !last(f) || diffDays(date, last(f)) > RECENT_DAYS;
  const visit = has.visitInDays !== null && has.visitInDays >= 0 && has.visitInDays <= 14;
  if (visit && has.visitInDays! <= 3 && fresh("coming")) return ["coming"];
  const order: ReadFormat[] = ["data", "myth", "world", "study", "plate", "experiment", "coming"];
  return order
    .filter((f) => fresh(f) && (f !== "data" || has.data) && (f !== "coming" || visit))
    .sort((a, b) => last(a).localeCompare(last(b)))
    .slice(0, FORMATS_OFFERED);
}

/** The experiment due a look back today: suggested 3 to 5 days ago and not followed up yet. */
export function experimentToCheck(date: string, past: PastRead[]): string | null {
  const e = past.filter((p) => p.format === "experiment" && p.experiment && p.date < date).sort((a, b) => a.date.localeCompare(b.date)).at(-1);
  if (!e) return null;
  const age = diffDays(date, e.date);
  return age >= 3 && age <= 5 && !past.some((p) => p.format === "followup" && p.date > e.date && p.date < date) ? e.experiment! : null;
}

const STOP = new Set("about after also around because been before being could does each even every from have into just like make more most much only other over really some still than that their them then there these they this those through very want week weeks what when where which while will with your you're pregnancy pregnant".split(" "));
const words = (s: string) => new Set((s.toLowerCase().match(/[a-z0-9']{4,}/g) ?? []).filter((w) => !STOP.has(w)).map((w) => w.replace(/(ing|ed|es|s)$/, "")));

/** Do two facts say the same thing? Shares most of the shorter one's meaningful words (at least 3, or 2 when both are very short). */
export function sameFact(a: string, b: string): boolean {
  const x = words(a), y = words(b);
  const shared = [...x].filter((w) => y.has(w)).length;
  return shared >= (Math.max(x.size, y.size) <= 3 ? 2 : 3) && shared / Math.min(x.size, y.size) >= 0.6;
}

export const wordCount = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
export const MAX_READ_WORDS = 140;

/** Enough of a read to show. */
export function isComplete(r: Partial<DailyRead> | null | undefined): r is DailyRead {
  return !!r && typeof r.title === "string" && !!r.title.trim() && typeof r.format === "string" && r.format in READ_FORMATS
    && typeof r.body === "string" && wordCount(r.body) >= 30 && typeof r.deeper === "string" && Array.isArray(r.covered);
}

/** What's wrong with a draft, in words Claude can act on. Empty when it's good to go. */
export function draftProblems(r: Partial<DailyRead>, offered: ReadFormat[], past: PastRead[]): string[] {
  if (!isComplete(r)) return ["It came back incomplete."];
  const out: string[] = [];
  if (!offered.includes(r.format)) out.push(`The format must be one of: ${offered.join(", ")}.`);
  if (wordCount(r.body) > MAX_READ_WORDS) out.push(`The body was ${wordCount(r.body)} words; keep it to 80–120.`);
  // A look back is meant to return to its experiment.
  if (r.format !== "followup") {
    const old = past.flatMap((p) => [p.title, ...p.covered]);
    const hit = [r.title, ...r.covered].map((f) => [f, old.find((o) => sameFact(f, o))] as const).find(([, o]) => o);
    if (hit) out.push(`"${hit[0]}" was already covered ("${hit[1]}"). Choose a different idea.`);
  }
  return out;
}

const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;

/**
 * Plain facts from her own log for the read, all computed here. Left out on purpose: temperature, heart
 * rate, breathing, HRV, weight and any "your sleep is falling" trend, which can only worry her.
 */
export function dataNotes(x: { today: string; meals: Meal[]; nights: Pick<WearableDay, "date" | "sleepScore">[]; workouts: Workout[] }): string[] {
  const { today, meals } = x;
  const out: string[] = [];
  const yesterday = addDays(today, -1);
  const mealDays = new Set(meals.map((m) => m.date));

  const week = caffeineWeek(meals, yesterday).filter((d) => mealDays.has(d.date));
  if (week.length >= 3 && week.some((d) => d.mg > 0)) {
    out.push(`Caffeine: ${Math.round(mean(week.map((d) => d.mg)))} mg a day on average over the last ${week.length} logged days (limit ${CAFFEINE_LIMIT_MG} mg); ${week.filter((d) => d.mg > CAFFEINE_LIMIT_MG).length} of them went past it.`);
    const bySource = new Map<string, number>();
    for (const d of week) for (const i of dayItems(meals, d.date)) if (i.micros.caffeineMg) bySource.set(i.name, (bySource.get(i.name) ?? 0) + i.micros.caffeineMg);
    const [name, mg] = [...bySource].sort((a, b) => b[1] - a[1])[0] ?? [];
    const all = [...bySource.values()].reduce((a, b) => a + b, 0);
    if (name) out.push(`Biggest caffeine source: ${name}, ${Math.round((mg! / all) * 100)}% of it.`);
  }

  // Oura dates a night by the morning it ends, so day d's caffeine goes with the sleep score on d+1.
  const sleep = new Map(x.nights.filter((n) => typeof n.sleepScore === "number").map((n) => [n.date, n.sleepScore as number]));
  const pairs = caffeineWeek(meals, yesterday, 42).filter((d) => mealDays.has(d.date) && sleep.has(addDays(d.date, 1))).map((d) => ({ mg: d.mg, s: sleep.get(addDays(d.date, 1))! }));
  const hi = pairs.filter((p) => p.mg >= 150), lo = pairs.filter((p) => p.mg < 150);
  if (hi.length >= 4 && lo.length >= 4) {
    const diff = Math.round(mean(hi.map((p) => p.s)) - mean(lo.map((p) => p.s)));
    out.push(Math.abs(diff) >= 3
      ? `Sleep score after days with 150 mg of caffeine or more runs ${Math.abs(diff)} points ${diff < 0 ? "lower" : "higher"} than after other days (${hi.length} days vs ${lo.length}). A pattern, not proof.`
      : `Sleep score is about the same after days with 150 mg of caffeine or more as after other days (${hi.length} days vs ${lo.length}).`);
  }

  const full = [...mealDays].filter((d) => d < today && d >= addDays(today, -7) && totals(dayItems(meals, d)).kcal >= 1000).sort().slice(-5);
  if (full.length >= 2) {
    const rows = full.map((d) => nourish(dayItems(meals, d)).rows);
    const avg = rows[0].map((r, i) => ({ ...r, have: mean(rows.map((q) => q[i].have)) })).sort((a, b) => a.have / a.amount - b.have / b.amount);
    const low = avg.filter((r) => r.have / r.amount < 0.8).slice(0, 2);
    const high = avg.at(-1)!;
    if (low.length) out.push(`Running low over ${full.length} fully logged days: ${low.map((r) => `${r.label} about ${Math.round(r.have)} of ${r.amount} ${r.unit}`).join("; ")}.`);
    if (high.have >= high.amount) out.push(`Covered well: ${high.label}, about ${Math.round(high.have)} of ${high.amount} ${high.unit}.`);
  }

  const foods = new Map<string, { name: string; days: Set<string> }>();
  for (const m of meals) {
    if (m.source === "prenatal" || m.date >= today || m.date < addDays(today, -7)) continue;
    for (const i of m.items) {
      const f = foods.get(foodKey(i.name)) ?? { name: i.name, days: new Set<string>() };
      f.days.add(m.date);
      foods.set(foodKey(i.name), f);
    }
  }
  const top = [...foods.values()].sort((a, b) => b.days.size - a.days.size)[0];
  if (top && top.days.size >= 4) out.push(`Most repeated food in the last 7 days: ${top.name}, on ${top.days.size} days, out of ${foods.size} different foods.`);

  const moves = x.workouts.filter((w) => w.date < today && w.date >= addDays(today, -7));
  if (moves.length) out.push(`Movement in the last 7 days: ${moves.map((w) => `${WORKOUT_LABEL[w.type]}${w.minutes ? ` ${w.minutes} min` : ""}`).join(", ")}.`);
  return out;
}
