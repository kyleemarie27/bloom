import type { DayLog, Flow, Mucus } from "./types.js";
import { cleanMeal, MEAL_SLOTS, type Meal } from "./food.js";
import { cleanTag, type Tag } from "./tags.js";
import { WORKOUT_TYPES, type WorkoutType } from "./workouts.js";

/**
 * "Tell Bloom about your day": one spoken or typed story becomes meals, tags, workouts and the day's
 * cycle fields. Claude reads it into a DayEntry; she checks every row; only then is it saved, as one
 * batch she can undo. Pure functions, shared by the app and the API.
 */

/** The day-log fields a story can fill. Never the pregnancy test: that one is always her own tap. */
export interface DayFields {
  flow?: Flow | null;
  intercourse?: boolean | null;
  cervical_mucus?: Mucus | null;
  mood?: string[];
  symptoms?: string[];
  notes?: string | null;
}

export interface EntryWorkout {
  type: WorkoutType;
  minutes: number | null;
  label: string | null;
  /** Clock time it started, "07:30", if said. */
  time: string | null;
}

export interface DayEntry {
  date: string;
  meals: Meal[];
  tags: Tag[];
  workouts: EntryWorkout[];
  day: DayFields;
  warnings: string[];
}

const FLOWS: Flow[] = ["none", "spotting", "light", "medium", "heavy"];
const MUCUS: Mucus[] = ["dry", "sticky", "creamy", "watery", "egg_white"];
const words = (v: unknown, max: number) =>
  (Array.isArray(v) ? v : []).map((s) => (typeof s === "string" ? s.trim().slice(0, 40) : "")).filter(Boolean).map((s) => s[0].toUpperCase() + s.slice(1)).slice(0, max);
const clock = (v: unknown) => (typeof v === "string" && /^([01]?\d|2[0-3]):[0-5]\d$/.test(v.trim()) ? v.trim().padStart(5, "0") : null);

/** A clock time on a day in her time zone, as an instant. `eastMin`: minutes east of UTC (−480 in California). */
export function atOn(date: string, time: string | null, eastMin: number | null): string | null {
  if (!time || eastMin === null) return null;
  const ms = Date.parse(`${date}T${time}:00Z`) - eastMin * 60_000;
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

/**
 * Anything (Claude's read, or the reviewed rows coming back from the app) held to valid values.
 * `eastMin` (minutes east of UTC, the x-bloom-offset header) places said times ("at 7:30").
 */
export function cleanDayEntry(x: any, eastMin: number | null = null): DayEntry {
  const date = typeof x?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x.date) ? x.date : "";
  const meals = (Array.isArray(x?.meals) ? x.meals : [])
    .map((m: any) => cleanMeal({ ...m, date, slot: MEAL_SLOTS.includes(m?.slot) ? m.slot : "snack", source: "voice" }))
    .filter((m: Meal | null): m is Meal => !!m && m.items.length > 0)
    .slice(0, 8);
  const seen = new Set<string>();
  const tags = (Array.isArray(x?.tags) ? x.tags : [])
    .map((t: any) => cleanTag({ ...t, date, at: t?.at ?? atOn(date, clock(t?.time), eastMin), source: "voice" }))
    .filter((t: Tag | null): t is Tag => !!t && !seen.has(t.name) && !!seen.add(t.name))
    .slice(0, 20);
  const workouts = (Array.isArray(x?.workouts) ? x.workouts : [])
    .filter((w: any) => WORKOUT_TYPES.includes(w?.type))
    .map((w: any): EntryWorkout => {
      const m = Number(w.minutes);
      return {
        type: w.type,
        minutes: Number.isFinite(m) && m > 0 ? Math.min(600, Math.round(m)) : null,
        label: typeof w.label === "string" && w.label.trim() ? w.label.trim().slice(0, 60) : null,
        time: clock(w.time),
      };
    })
    .slice(0, 6);
  const d = x?.day ?? {};
  const day: DayFields = {};
  if (FLOWS.includes(d.flow)) day.flow = d.flow;
  if (d.intercourse === true) day.intercourse = true;
  if (MUCUS.includes(d.cervical_mucus)) day.cervical_mucus = d.cervical_mucus;
  const mood = words(d.mood, 6);
  if (mood.length) day.mood = mood;
  const symptoms = words(d.symptoms, 12);
  if (symptoms.length) day.symptoms = symptoms;
  if (typeof d.notes === "string" && d.notes.trim()) day.notes = d.notes.trim().slice(0, 1000);
  const warnings = (Array.isArray(x?.warnings) ? x.warnings : []).filter((w: unknown) => typeof w === "string").slice(0, 6);
  return { date, meals, tags, workouts, day, warnings };
}

/** True when there's nothing in it to save. */
export const entryEmpty = (e: DayEntry) => !e.meals.length && !e.tags.length && !e.workouts.length && !Object.keys(e.day).length;

const union = (a: string[], b: string[]) => {
  const out = [...a];
  for (const s of b) if (!out.some((x) => x.toLowerCase() === s.toLowerCase())) out.push(s);
  return out;
};

/**
 * The story's day fields on top of what's already logged: it adds, it never erases. Moods and symptoms
 * join the ones there; notes are added under the old ones; flow, mucus and intercourse fill in.
 */
export function mergeDay(existing: DayLog | null | undefined, f: DayFields, date: string): DayLog {
  const base: DayLog = existing ?? { date };
  const mood = union(base.mood ? base.mood.split(/,\s*/).filter(Boolean) : [], f.mood ?? []);
  const notes = f.notes ? (base.notes ? `${base.notes}\n${f.notes}` : f.notes) : base.notes ?? null;
  return {
    ...base,
    date,
    flow: f.flow ?? base.flow ?? null,
    intercourse: f.intercourse ? true : base.intercourse ?? null,
    cervical_mucus: f.cervical_mucus ?? base.cervical_mucus ?? null,
    mood: mood.length ? mood.join(", ") : null,
    symptoms: union(base.symptoms ?? [], f.symptoms ?? []),
    notes,
  };
}
