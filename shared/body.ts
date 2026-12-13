import { addDays, diffDays, isISODate } from "./dates.js";

/**
 * Weight and body composition. Pure functions, shared by the app and the API.
 *
 * Rules (docs/PRD.md → M1, M2, Guardrails):
 * - Several weigh-ins a day are allowed; the trend uses the first morning reading of each day
 *   (a reading with no time counts as morning).
 * - The trend is a 7-day moving average. The coach and the goal engine only ever use the average,
 *   never one day's number, and need at least 3 readings in the 7 days to trust it.
 * - The weekly rate is the slope of the daily readings over the last 14 days (least squares),
 *   in lb a week, positive when losing. It needs at least 4 readings spread over at least 7 days.
 * - For the floors, lean mass means fat-free mass: DEXA lean tissue plus bone (BMC), or total
 *   minus fat when bone isn't given. That's the mass the energy-availability research uses.
 */

export interface WeightEntry {
  id?: number;
  date: string;
  /** ISO timestamp when known. */
  takenAt?: string | null;
  lb: number;
  source?: string | null;
}

export interface DailyWeight {
  date: string;
  lb: number;
}

export interface TrendPoint {
  date: string;
  /** That day's first reading, if any. */
  lb: number | null;
  /** 7-day moving average ending that day (null with fewer than 2 readings in the 7 days). */
  avg: number | null;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** The first reading of each day, oldest first. */
export function dailyWeights(entries: WeightEntry[]): DailyWeight[] {
  const first = new Map<string, WeightEntry>();
  for (const e of entries) {
    const cur = first.get(e.date);
    // No time = morning, so it sorts first.
    const key = (x: WeightEntry) => x.takenAt ?? "";
    if (!cur || key(e) < key(cur)) first.set(e.date, e);
  }
  return [...first.values()].map((e) => ({ date: e.date, lb: e.lb })).sort((a, b) => a.date.localeCompare(b.date));
}

/** Readings in [date − 6, date]. */
function window7(days: DailyWeight[], date: string): DailyWeight[] {
  const from = addDays(date, -6);
  return days.filter((d) => d.date >= from && d.date <= date);
}

/** The 7-day moving average ending on `date`, or null with fewer than `min` readings in the window. */
export function movingAverage(days: DailyWeight[], date: string, min = 3): number | null {
  const w = window7(days, date);
  if (w.length < min) return null;
  return round1(w.reduce((s, d) => s + d.lb, 0) / w.length);
}

/** Every day from `from` to `to`, with that day's reading and the 7-day average (for the chart). */
export function trendSeries(entries: WeightEntry[], from: string, to: string): TrendPoint[] {
  const days = dailyWeights(entries);
  const byDate = new Map(days.map((d) => [d.date, d.lb]));
  const out: TrendPoint[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push({ date: d, lb: byDate.get(d) ?? null, avg: movingAverage(days, d, 2) });
  return out;
}

/** How fast weight is falling over the 14 days ending `today`, in lb a week (positive = losing). */
export function weeklyRate(entries: WeightEntry[], today: string): number | null {
  const from = addDays(today, -13);
  const pts = dailyWeights(entries).filter((d) => d.date >= from && d.date <= today);
  if (pts.length < 4 || diffDays(pts.at(-1)!.date, pts[0].date) < 7) return null;
  const xs = pts.map((p) => diffDays(p.date, from));
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = pts.reduce((a, p) => a + p.lb, 0) / pts.length;
  let num = 0;
  let den = 0;
  pts.forEach((p, i) => {
    num += (xs[i] - mx) * (p.lb - my);
    den += (xs[i] - mx) ** 2;
  });
  const perDay = num / den;
  return round1(-perDay * 7) + 0; // + 0 turns -0 into 0
}

/** "about 0.3 lb a week", "steady", "up about 0.4 lb a week". */
export function rateLabel(rate: number | null): string | null {
  if (rate === null) return null;
  if (Math.abs(rate) < 0.1) return "steady";
  return rate > 0 ? `down about ${rate.toFixed(1)} lb a week` : `up about ${Math.abs(rate).toFixed(1)} lb a week`;
}

export interface WeightSummary {
  /** The latest reading and its date. */
  last: DailyWeight | null;
  /** 7-day average as of today, when there are at least 3 readings in the last 7 days. */
  avg: number | null;
  rate: number | null;
}

export function weightSummary(entries: WeightEntry[], today: string): WeightSummary {
  const days = dailyWeights(entries).filter((d) => d.date <= today);
  return { last: days.at(-1) ?? null, avg: movingAverage(days, today), rate: weeklyRate(entries, today) };
}

/**
 * The weight to plan from: the 7-day average once there are enough mornings, otherwise the latest
 * weigh-in if it's from the last three weeks. One weigh-in is enough to set a calorie range; the
 * average takes over as more come in.
 */
export function workingWeight(s: WeightSummary, today: string): number | null {
  if (s.avg !== null) return s.avg;
  if (s.last && diffDays(today, s.last.date) <= 21) return s.last.lb;
  return null;
}

/** A DEXA scan, as reported (pounds and percent). */
export interface BodyScan {
  id?: number;
  date: string;
  provider: string | null;
  bodyFatPct: number | null;
  totalLb: number | null;
  fatLb: number | null;
  /** Lean tissue, without bone. */
  leanLb: number | null;
  /** Bone mineral content. */
  bmcLb: number | null;
  /** Visceral fat (VAT) mass. */
  visceralLb: number | null;
  /** Bone mineral density, g/cm², with its T- and Z-scores. */
  bmd: number | null;
  boneT: number | null;
  boneZ: number | null;
  /** Regional detail: fat % by region (arms, legs, trunk, android, gynoid) and the A/G ratio. */
  regions: Record<string, number> | null;
  /** Whether the original PDF is stored. */
  hasPdf?: boolean;
  source?: string | null;
}

const NUM_FIELDS = ["bodyFatPct", "totalLb", "fatLb", "leanLb", "bmcLb", "visceralLb", "bmd", "boneT", "boneZ"] as const;
const RANGES: Record<(typeof NUM_FIELDS)[number], [number, number]> = {
  bodyFatPct: [3, 70], totalLb: [60, 500], fatLb: [3, 300], leanLb: [30, 300], bmcLb: [1, 15],
  visceralLb: [0, 20], bmd: [0.3, 2.5], boneT: [-6, 6], boneZ: [-6, 6],
};
export const REGION_KEYS = ["arms", "legs", "trunk", "android", "gynoid", "agRatio"] as const;

/** Validate a scan (from the AI read, the review form or the database). Out-of-range numbers become null. */
export function cleanBodyScan(x: any): BodyScan | null {
  if (!x || typeof x !== "object" || !isISODate(x.date)) return null;
  const out: BodyScan = {
    id: Number.isInteger(x.id) ? x.id : undefined,
    date: x.date,
    provider: typeof x.provider === "string" && x.provider.trim() ? x.provider.trim().slice(0, 60) : null,
    bodyFatPct: null, totalLb: null, fatLb: null, leanLb: null, bmcLb: null, visceralLb: null, bmd: null, boneT: null, boneZ: null,
    regions: null,
    source: typeof x.source === "string" ? x.source.slice(0, 40) : null,
  };
  for (const k of NUM_FIELDS) {
    const n = x[k] === null || x[k] === "" || x[k] === undefined ? NaN : Number(x[k]);
    const [lo, hi] = RANGES[k];
    out[k] = Number.isFinite(n) && n >= lo && n <= hi ? Math.round(n * 100) / 100 : null;
  }
  if (x.regions && typeof x.regions === "object") {
    const r: Record<string, number> = {};
    for (const k of REGION_KEYS) {
      const n = Number(x.regions[k]);
      if (Number.isFinite(n) && n > 0 && n < 100) r[k] = Math.round(n * 100) / 100;
    }
    out.regions = Object.keys(r).length ? r : null;
  }
  // Fill what follows from the rest, so a report that gives total and fat% still has fat and lean.
  if (out.bodyFatPct === null && out.fatLb !== null && out.totalLb) out.bodyFatPct = round1((out.fatLb / out.totalLb) * 100);
  if (out.fatLb === null && out.bodyFatPct !== null && out.totalLb) out.fatLb = round1((out.totalLb * out.bodyFatPct) / 100);
  if (out.bodyFatPct === null && out.leanLb === null && out.fatLb === null) return null;
  return out;
}

/** Fat-free mass in lb (lean + bone, or total − fat), the lean mass the floors use. */
export function fatFreeLb(s: BodyScan): number | null {
  if (s.leanLb !== null) return round1(s.leanLb + (s.bmcLb ?? 0));
  if (s.totalLb !== null && s.fatLb !== null) return round1(s.totalLb - s.fatLb);
  return null;
}

export type ScanDelta = Partial<Record<"bodyFatPct" | "leanLb" | "fatLb" | "visceralLb" | "boneZ", number>>;

/** Change since the previous scan, for each field both scans have. */
export function scanDelta(cur: BodyScan, prev: BodyScan | null | undefined): ScanDelta | null {
  if (!prev) return null;
  const out: ScanDelta = {};
  for (const k of ["bodyFatPct", "leanLb", "fatLb", "visceralLb", "boneZ"] as const) {
    if (cur[k] !== null && prev[k] !== null) out[k] = Math.round((cur[k]! - prev[k]!) * 10) / 10;
  }
  return out;
}

/** When the next DEXA is due: the last scan plus the cadence. Null in pregnancy (scans pause) or with no scan. */
export function nextScanDue(scans: BodyScan[], everyMonths: number, pregnant: boolean): string | null {
  if (pregnant || !scans.length || everyMonths <= 0) return null;
  const last = [...scans].sort((a, b) => a.date.localeCompare(b.date)).at(-1)!;
  const d = new Date(`${last.date}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + everyMonths);
  return d.toISOString().slice(0, 10);
}
