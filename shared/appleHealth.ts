import { classifyActivity, type Workout } from "./workouts.js";
import type { Tag } from "./tags.js";

/**
 * Apple Health workouts, sent by an iPhone Shortcut (or the Health Auto Export app). A website can't
 * read Apple Health itself, so the phone sends them: this turns whatever arrives into Bloom workouts.
 *
 * Accepted bodies:
 *   one workout                    {type, start, end?, minutes?, kcal?, id?}
 *   a list                         {workouts: [...]}  or  [...]
 *   Health Auto Export's format    {data: {workouts: [{id, name, start, end, duration (s), activeEnergyBurned: {qty, units}}]}}
 *   mindful minutes                {mindful: [{start, end?, minutes?}]}, or any item named "Mindful", "Meditation" or "Breathe",
 *                                  or Health Auto Export's {data: {metrics: [{name: "mindful_minutes", data: [{date, qty}]}]}}
 *
 * Dates: ISO 8601 ("2026-12-05T07:02:00-08:00", which the Shortcut's Format Date → ISO 8601 gives) or
 * Health Auto Export's "2026-12-05 07:02:00 -0800". The day is read from the text as written, so it's
 * the phone's local day, not UTC's.
 */
export interface HealthImport {
  workouts: Workout[];
  /** Mindful minutes (a "Mindful Session", or anything named meditation or breathing) as Meditation tags. */
  tags: Tag[];
  /** Items that couldn't be read, with why. */
  skipped: string[];
}

const MAX_ITEMS = 200;

/** Parse a timestamp, accepting "2026-12-05 07:02:00 -0800" as well as ISO 8601. */
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
export function parseHealthTime(v: unknown): { day: string; ms: number } | null {
  if (typeof v !== "string") return null;
  const s = v.replace(/[\u202f\u00a0]/g, " ").trim();
  // A Shortcut that drops a date straight into the body sends it as written on the phone: "Dec 7, 2026 at 7:05 PM".
  // No zone comes with it, so the time is read as UTC; the day, which is what Bloom files it under, is hers.
  const t = s.match(/^([A-Za-z]{3,9})\.? (\d{1,2}), (\d{4})(?:,| at) (\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AP]M)?$/i);
  if (t) {
    const mon = MONTHS.indexOf(t[1].slice(0, 3).toLowerCase());
    if (mon < 0) return null;
    let h = Number(t[4]) % (t[7] ? 12 : 24);
    if (t[7]?.toUpperCase() === "PM") h += 12;
    const day = `${t[3]}-${String(mon + 1).padStart(2, "0")}-${t[2].padStart(2, "0")}`;
    const ms = Date.UTC(Number(t[3]), mon, Number(t[2]), h, Number(t[5]), Number(t[6] ?? 0));
    return Number.isFinite(ms) ? { day, ms } : null;
  }
  const m = s.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)\s*(Z|[+-]\d{2}:?\d{2})?$/);
  if (!m) return null;
  const zone = !m[3] ? "" : m[3] === "Z" ? "Z" : m[3].includes(":") ? m[3] : `${m[3].slice(0, 3)}:${m[3].slice(3)}`;
  const ms = Date.parse(`${m[1]}T${m[2]}${zone}`);
  return Number.isFinite(ms) ? { day: m[1], ms } : null;
}

const num = (v: unknown): number | null => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim()) {
    const n = Number(v.replace(",", ".").replace(/[^\d.]/g, ""));
    return Number.isFinite(n) ? n : null;
  }
  return null;
};

/** kcal from a number, "312 kcal", or {qty, units} (kJ converted). */
function kcalOf(v: unknown): number | null {
  if (v && typeof v === "object" && "qty" in v) {
    const qty = num((v as { qty: unknown }).qty);
    const units = String((v as { units?: unknown }).units ?? "kcal").toLowerCase();
    if (qty === null) return null;
    return Math.round(units === "kj" ? qty / 4.184 : qty);
  }
  const n = num(v);
  if (n === null) return null;
  return Math.round(typeof v === "string" && /kj/i.test(v) ? n / 4.184 : n);
}

/** One workout from one item, or why it was skipped. */
export function fromHealthWorkout(x: unknown): Workout | string {
  if (!x || typeof x !== "object") return "not a workout";
  const o = x as Record<string, unknown>;
  const name = [o.type, o.name, o.activity, o.workoutActivityType].find((v) => typeof v === "string" && v.trim()) as string | undefined;
  const start = parseHealthTime(o.start ?? o.startDate ?? o.start_date);
  if (!start) return `${name ?? "workout"}: no start time Bloom can read`;
  const end = parseHealthTime(o.end ?? o.endDate ?? o.end_date);
  // Minutes: from start and end when both are there, else "minutes", else Health Auto Export's seconds.
  let minutes = end && end.ms > start.ms ? (end.ms - start.ms) / 60_000 : num(o.minutes) ?? (num(o.duration) !== null ? num(o.duration)! / 60 : null);
  if (minutes !== null) minutes = Math.max(0, Math.min(24 * 60, Math.round(minutes)));
  let kcal = kcalOf(o.kcal ?? o.activeEnergyBurned ?? o.activeEnergy ?? o.energy ?? o.calories);
  if (kcal !== null) kcal = Math.max(0, Math.min(5000, kcal));
  const startAt = new Date(start.ms).toISOString();
  const label = (name ?? "").replace(/^HKWorkoutActivityType/, "").slice(0, 60) || null;
  // The app it came from settles a vague name: Ladder is a strength app.
  const app = typeof o.source === "string" ? o.source : "";
  const named = classifyActivity(label);
  const type = named === "other" && /ladder/i.test(app) ? "strength" : named;
  // Health's own id when sent; otherwise the start time and type, so sending the same day twice is harmless.
  const id = typeof o.id === "string" && o.id.trim() ? o.id.trim() : typeof o.uuid === "string" && o.uuid.trim() ? o.uuid.trim() : `${startAt}/${type}`;
  return { date: start.day, type, minutes, kcal, startAt, label, source: "health", externalId: `health:${id}`.slice(0, 80) };
}

const nameOf = (o: Record<string, unknown>) => [o.type, o.name, o.activity, o.workoutActivityType].find((v) => typeof v === "string" && v.trim()) as string | undefined;
const isMindful = (x: unknown) => !!x && typeof x === "object" && /mindful|meditat|breath/i.test(nameOf(x as Record<string, unknown>) ?? "");

/** A mindful session as a Meditation tag, or why it was skipped. */
export function fromMindful(x: unknown): Tag | string {
  if (!x || typeof x !== "object") return "not a mindful session";
  const o = x as Record<string, unknown>;
  const start = parseHealthTime(o.start ?? o.startDate ?? o.start_date);
  if (!start) return "mindful session: no start time Bloom can read";
  const end = parseHealthTime(o.end ?? o.endDate ?? o.end_date);
  let minutes = end && end.ms > start.ms ? (end.ms - start.ms) / 60_000 : num(o.minutes) ?? (num(o.duration) !== null ? num(o.duration)! / 60 : null);
  if (minutes !== null) minutes = Math.max(1, Math.min(600, Math.round(minutes)));
  const at = new Date(start.ms).toISOString();
  const id = typeof o.id === "string" && o.id.trim() ? o.id.trim() : typeof o.uuid === "string" && o.uuid.trim() ? o.uuid.trim() : at;
  return { date: start.day, at, name: "Meditation", amount: minutes, source: "health", externalId: `health:mindful:${id}`.slice(0, 80) };
}

/** Every workout (and mindful session) in a request body. */
export function readHealthImport(body: unknown): HealthImport {
  const b = body as Record<string, any> | unknown[] | null;
  const list: unknown[] = Array.isArray(b)
    ? b
    : Array.isArray(b?.workouts) ? b.workouts
    : Array.isArray(b?.data?.workouts) ? b.data.workouts
    : b && typeof b === "object" && !(b as any).data ? [b]
    : [];
  const out: HealthImport = { workouts: [], tags: [], skipped: [] };
  const mindful: unknown[] = Array.isArray((b as any)?.mindful) ? (b as any).mindful : [];
  // Health Auto Export sends mindful minutes as a metric: {data: {metrics: [{name: "mindful_minutes", data: [{date, qty}]}]}}.
  const metrics: unknown[] = Array.isArray((b as any)?.data?.metrics) ? (b as any).data.metrics : [];
  for (const m of metrics as Record<string, any>[]) {
    if (!/mindful/i.test(String(m?.name ?? "")) || !Array.isArray(m?.data)) continue;
    for (const p of m.data.slice(0, MAX_ITEMS)) mindful.push({ start: p?.date ?? p?.start ?? p?.startDate, end: p?.end ?? p?.endDate, minutes: p?.qty });
  }
  for (const item of mindful.slice(0, MAX_ITEMS)) {
    const t = fromMindful(item);
    if (typeof t === "string") out.skipped.push(t);
    else out.tags.push(t);
  }
  for (const item of list.slice(0, MAX_ITEMS)) {
    if (item === b && mindful.length) continue; // a body that only had mindful minutes
    if (isMindful(item)) {
      const t = fromMindful(item);
      if (typeof t === "string") out.skipped.push(t);
      else out.tags.push(t);
      continue;
    }
    const w = fromHealthWorkout(item);
    if (typeof w === "string") out.skipped.push(w);
    else out.workouts.push(w);
  }
  if (list.length > MAX_ITEMS) out.skipped.push(`${list.length - MAX_ITEMS} more left out: send at most ${MAX_ITEMS} at a time`);
  return out;
}
