import { addDays, diffDays, parseISO } from "./dates.js";

/**
 * Workouts and the weekly movement goals. Pure functions, shared by the app and the API.
 *
 * Rules (docs/PRD.md → M7):
 * - Goals count the workouts you mean: strength, yoga, cardio and hikes. Walks (and anything Bloom
 *   can't place) never tick off a goal, but every session, walks included, adds to the calories burned.
 * - There's no minimum length: a logged session counts.
 * - The same session from two sources (a quick log and Oura) is one session: same day, same type,
 *   and either both have start times within 30 minutes, or one has no start time.
 * - Weeks run Sunday to Saturday, the same as the calendar grid.
 */

export type WorkoutType = "strength" | "yoga" | "cardio" | "hike" | "walk" | "other";
export const WORKOUT_TYPES: WorkoutType[] = ["strength", "yoga", "cardio", "hike", "walk", "other"];
export const WORKOUT_LABEL: Record<WorkoutType, string> = {
  strength: "Strength", yoga: "Yoga", cardio: "Cardio", hike: "Hike", walk: "Walk", other: "Other",
};

export interface Workout {
  id?: number;
  date: string;
  type: WorkoutType;
  minutes: number | null;
  kcal: number | null;
  /** ISO start time, when known (Oura has it; a quick log doesn't). */
  startAt?: string | null;
  /** What the source called it, e.g. Oura's "strength_training". */
  label?: string | null;
  /** "manual", "oura", "health" (Apple Health), or e.g. "manual+oura" once merged. */
  source: string;
  /** The device's id, prefixed by the device: "oura:…" or "health:…". */
  externalId?: string | null;
}

/** Whether a workout of this type ticks off a weekly goal. Walks and "other" never do. */
export const countsTowardGoal = (t: WorkoutType) => t === "strength" || t === "yoga" || t === "cardio" || t === "hike";

/** Map a source's activity name (Oura's "strength_training", "hiking", "walking"...) to a type. */
export function classifyActivity(name: string | null | undefined): WorkoutType {
  const s = (name ?? "").toLowerCase().replace(/[^a-z]/g, "");
  if (!s) return "other";
  if (/hik/.test(s)) return "hike";
  if (/walk/.test(s)) return "walk";
  if (/yoga/.test(s)) return "yoga";
  if (/strength|weight|lift|functional|crossfit|resistance|bodyweight|kettlebell|core|barre/.test(s)) return "strength";
  if (/run|jog|cycl|bik|spin|row|ellip|swim|hiit|interval|cardio|dance|stair|aerobic|boxing|kickbox|tennis|soccer|basketball|ski|skat/.test(s)) return "cardio";
  return "other";
}

/** Are these the same session seen twice (e.g. quick-logged and then synced from Oura)? */
export function sameSession(a: Workout, b: Workout): boolean {
  // The same device's id for the same session settles it, even if Bloom now reads its type differently.
  if (a.externalId && b.externalId && a.externalId === b.externalId) return true;
  if (a.date !== b.date || a.type !== b.type) return false;
  // Two ids from the same device (Oura's sync, Oura again) settle it. Ids from different devices
  // (Oura's copy and Apple Health's copy of one session) fall through to the start times.
  if (a.externalId && b.externalId && deviceOf(a.externalId) === deviceOf(b.externalId)) return a.externalId === b.externalId;
  if (a.startAt && b.startAt) return Math.abs(Date.parse(a.startAt) - Date.parse(b.startAt)) <= 30 * 60_000;
  return true;
}

const deviceOf = (externalId: string) => externalId.split(":")[0];

/**
 * One session from two records: keep the measured numbers (from a device), and both sources.
 * The first device to report a session keeps it; the same device sending it again refreshes it, so
 * the numbers don't flip back and forth between Oura and Apple Health on every sync.
 */
export function mergeSessions(kept: Workout, incoming: Workout): Workout {
  const refresh = !!incoming.externalId && (!kept.externalId || deviceOf(kept.externalId) === deviceOf(incoming.externalId));
  const device = refresh ? incoming : kept.externalId ? kept : incoming;
  const sources = new Set([...kept.source.split("+"), ...incoming.source.split("+")]);
  return {
    ...kept,
    type: refresh ? incoming.type : kept.type,
    minutes: device.minutes ?? kept.minutes ?? incoming.minutes,
    kcal: device.kcal ?? kept.kcal ?? incoming.kcal,
    startAt: device.startAt ?? kept.startAt ?? incoming.startAt ?? null,
    label: device.label ?? kept.label ?? incoming.label ?? null,
    externalId: device.externalId ?? kept.externalId ?? null,
    source: ["manual", "oura", "health"].filter((s) => sources.has(s)).join("+") || incoming.source,
  };
}

/**
 * Add a workout to a list, merging it into the session it duplicates if there is one.
 * Returns the new list and the record that was saved (merged or new).
 */
export function addWorkout(list: Workout[], w: Workout): { list: Workout[]; saved: Workout; merged: boolean } {
  const i = list.findIndex((x) => sameSession(x, w));
  if (i < 0) return { list: [...list, w], saved: w, merged: false };
  const saved = mergeSessions(list[i], w);
  return { list: list.map((x, k) => (k === i ? saved : x)), saved, merged: true };
}

export interface ActivityGoal {
  /** What counts: strength, yoga, or cardio_hike (a cardio session or a hike). */
  kind: "strength" | "yoga" | "cardio_hike";
  perWeek: number;
  /** "2 to 3x": the upper end, shown only. */
  upTo?: number | null;
  active: boolean;
}

export const DEFAULT_ACTIVITY_GOALS: ActivityGoal[] = [
  { kind: "strength", perWeek: 2, upTo: 3, active: true },
  { kind: "yoga", perWeek: 1, upTo: null, active: true },
  { kind: "cardio_hike", perWeek: 1, upTo: null, active: true },
];
export const ACTIVITY_GOAL_LABEL: Record<ActivityGoal["kind"], string> = {
  strength: "Strength", yoga: "Yoga", cardio_hike: "Cardio or a hike",
};

const matches = (g: ActivityGoal["kind"], t: WorkoutType) => (g === "cardio_hike" ? t === "cardio" || t === "hike" : g === t);

/** Sunday of the week `date` is in. */
export const weekStart = (date: string) => addDays(date, -parseISO(date).getUTCDay());

export interface WeekProgress {
  start: string;
  goals: { kind: ActivityGoal["kind"]; done: number; target: number; hit: boolean }[];
  hit: number;
  total: number;
}

/** How many of the week's movement goals were hit (counting only sessions that count). */
export function weekProgress(workouts: Workout[], goals: ActivityGoal[], date: string): WeekProgress {
  const start = weekStart(date);
  const inWeek = workouts.filter((w) => diffDays(w.date, start) >= 0 && diffDays(w.date, start) < 7 && countsTowardGoal(w.type));
  const rows = goals.filter((g) => g.active).map((g) => {
    const done = inWeek.filter((w) => matches(g.kind, w.type)).length;
    return { kind: g.kind, done, target: g.perWeek, hit: done >= g.perWeek };
  });
  return { start, goals: rows, hit: rows.filter((r) => r.hit).length, total: rows.length };
}

/** Rough kcal per minute by type, for sessions logged without a calorie number. */
const KCAL_PER_MIN: Record<WorkoutType, number> = { strength: 5, yoga: 3, cardio: 8, hike: 6, walk: 4, other: 4 };

/** A session's calories: as measured, or estimated from minutes. */
export const workoutKcal = (w: Workout) => w.kcal ?? (w.minutes ? Math.round(w.minutes * KCAL_PER_MIN[w.type]) : 0);

/**
 * Calories burned through movement on one day. Oura's active calories already include every step
 * and session, so when it has the day, that's the number (adding workouts on top would count them
 * twice). Without it, every logged session adds up, walks included.
 * Phase 2 applies the wearable discount when this feeds the calorie target.
 */
export function activityBurn(date: string, workouts: Workout[], ouraActiveKcal: number | null | undefined): { kcal: number; from: "oura" | "workouts" } {
  if (ouraActiveKcal != null) return { kcal: Math.round(ouraActiveKcal), from: "oura" };
  return { kcal: workouts.filter((w) => w.date === date).reduce((s, w) => s + workoutKcal(w), 0), from: "workouts" };
}

/**
 * Movement in pregnancy (docs/PRD.md → open questions, settled Dec 2026). The usual guidance for a
 * healthy pregnancy is about 150 minutes a week of moderate movement, with strength work twice a week
 * and prenatal yoga welcome. So in pregnancy the goal is minutes, and every session counts toward
 * them, walks included; strength and yoga are gentle extras. Sessions logged without a length add
 * no minutes (Bloom doesn't guess). Going past 150 earns a check, never extra praise.
 */
export const PREG_MINUTES_PER_WEEK = 150;
export const PREG_EXTRAS: { kind: "strength" | "yoga"; perWeek: number }[] = [
  { kind: "strength", perWeek: 2 },
  { kind: "yoga", perWeek: 1 },
];

export interface PregMovement {
  start: string;
  minutes: number;
  target: number;
  hit: boolean;
  /** Sessions this week with no length, shown so a quick log isn't silently ignored. */
  untimed: number;
  extras: { kind: "strength" | "yoga"; done: number; target: number; hit: boolean }[];
}

export function pregMovement(workouts: Workout[], date: string, active: { date: string; activeMin?: number | null }[] = []): PregMovement {
  // The last 7 days, today included: a rolling week, so Sunday morning doesn't read 0.
  const start = addDays(date, -6);
  const inRange = (d: string) => d >= start && d <= date;
  const inWeek = workouts.filter((w) => inRange(w.date));
  // Each day counts the larger of her logged sessions and Oura's all-day active minutes, so a walk
  // Oura saw but never filed as a workout still counts, and a logged workout isn't counted twice.
  const days = new Map<string, number>();
  for (const w of inWeek) days.set(w.date, (days.get(w.date) ?? 0) + (w.minutes && w.minutes > 0 ? Math.round(w.minutes) : 0));
  for (const a of active) if (inRange(a.date) && a.activeMin != null) days.set(a.date, Math.max(days.get(a.date) ?? 0, a.activeMin));
  const minutes = [...days.values()].reduce((s, m) => s + m, 0);
  const extras = PREG_EXTRAS.map((e) => {
    const done = inWeek.filter((w) => w.type === e.kind).length;
    return { kind: e.kind, done, target: e.perWeek, hit: done >= e.perWeek };
  });
  return {
    start, minutes, target: PREG_MINUTES_PER_WEEK, hit: minutes >= PREG_MINUTES_PER_WEEK,
    untimed: inWeek.filter((w) => !w.minutes).length, extras,
  };
}
