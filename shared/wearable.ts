import { addDays, diffDays } from "./dates.js";

/**
 * Nightly numbers from a wearable (Oura today). One row per night, dated by the morning you woke up,
 * the same way a basal temperature taken on waking is dated.
 */
export interface WearableDay {
  date: string;
  /** Skin temperature vs. your own baseline, °C (Oura's temperature_deviation). */
  tempDev: number | null;
  /** Lowest resting heart rate in the night, bpm. */
  rhr: number | null;
  /** Average overnight HRV, ms. */
  hrv: number | null;
  /** Average breaths per minute and average heart rate over the main sleep (Oura's average_breath, average_heart_rate). */
  respRate?: number | null;
  avgHr?: number | null;
  /** That day's steps, active calories and sleep score (Oura's daily activity and sleep). */
  steps?: number | null;
  activeKcal?: number | null;
  /** Oura's medium + high activity minutes that day (all-day movement, not only workouts). */
  activeMin?: number | null;
  /** Her Oura move goal that day, in active calories. */
  activeTargetKcal?: number | null;
  sleepScore?: number | null;
  /** Oura stress: minutes in high stress and in high recovery, and the day's word ("restored", "normal", "stressful"). */
  stressHighMin?: number | null;
  recoveryHighMin?: number | null;
  stressSummary?: string | null;
  /** Oura resilience level ("limited", "adequate", "solid", "strong", "exceptional"). */
  resilience?: string | null;
  /** Oura heart health: cardiovascular age (years) and VO2 max. */
  vascularAge?: number | null;
  vo2Max?: number | null;
}

export interface ThermalShift {
  /** First of the nights that stayed high. */
  firstHigh: string;
  /** Ovulation is taken as the day before the first high night. */
  ovulation: string;
  /** How far above the earlier nights, °C (average of the high nights minus the baseline). */
  rise: number;
  /** The baseline the high nights were compared with (average of up to 6 earlier nights), °C. */
  baseline: number;
}

/** How far above the earlier nights each of the high nights must be. */
export const SHIFT_RISE = 0.2;
/** Nights in a row that must stay high. */
export const SHIFT_NIGHTS = 3;

/**
 * A sustained temperature rise: the wearable version of the basal temperature "three over six"
 * rule. Progesterone after ovulation lifts temperature by roughly 0.2–0.5 °C and keeps it up until
 * the period. Bloom looks for 3 nights in a row each at least 0.2 °C above the average of the 6
 * nights before them (at least 4 of those 6 must have data, and the 3 high nights can't be split by
 * a missing night). Only nights in [from, to] are searched, so a shift is found within one cycle.
 */
export function thermalShift(days: WearableDay[], from: string, to: string): ThermalShift | null {
  const nights = days
    .filter((d) => d.tempDev !== null && d.date >= addDays(from, -6) && d.date <= to)
    .sort((a, b) => a.date.localeCompare(b.date));
  for (let i = 0; i + SHIFT_NIGHTS <= nights.length; i++) {
    const first = nights[i];
    if (first.date < from) continue;
    const high = nights.slice(i, i + SHIFT_NIGHTS);
    if (diffDays(high.at(-1)!.date, first.date) !== SHIFT_NIGHTS - 1) continue;
    const before = nights.filter((n) => n.date < first.date && n.date >= addDays(first.date, -6));
    if (before.length < 4) continue;
    const baseline = mean(before.map((n) => n.tempDev!));
    if (high.every((n) => n.tempDev! >= baseline + SHIFT_RISE)) {
      return {
        firstHigh: first.date,
        ovulation: addDays(first.date, -1),
        rise: round2(mean(high.map((n) => n.tempDev!)) - baseline),
        baseline: round2(baseline),
      };
    }
  }
  return null;
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const round2 = (n: number) => Math.round(n * 100) / 100;

export interface TempPattern {
  /** Days from LH peak to the first high night, one per cycle that has both. */
  peakToRise: number[];
  /** Resting heart rate after ovulation minus before, bpm, one per cycle with enough nights. */
  rhrLift: number[];
  /** Temperature rise size, °C, one per cycle with a shift. */
  rises: number[];
}

/**
 * What your past cycles say about your own temperature and heart rate: how long after the LH
 * peak the rise shows up, how big it is, and how much your resting heart rate lifts after ovulation.
 */
export function tempPattern(
  cycles: { start: string; end: string | null; periodEnd: string; ovulation: string; ovulationConfirmed: boolean; lhPeak: string | null; tempShift: ThermalShift | null }[],
  days: WearableDay[],
): TempPattern {
  const out: TempPattern = { peakToRise: [], rhrLift: [], rises: [] };
  const rhrBetween = (a: string, b: string) => {
    const xs = days.filter((d) => d.date >= a && d.date <= b && d.rhr !== null).map((d) => d.rhr!);
    return xs.length >= 4 ? mean(xs) : null;
  };
  for (const c of cycles) {
    if (c.tempShift) out.rises.push(c.tempShift.rise);
    if (c.lhPeak && c.tempShift) out.peakToRise.push(diffDays(c.tempShift.firstHigh, c.lhPeak));
    if (c.end && c.ovulationConfirmed) {
      const before = rhrBetween(addDays(c.periodEnd, 1), addDays(c.ovulation, -1));
      const after = rhrBetween(addDays(c.ovulation, 3), c.end);
      if (before !== null && after !== null) out.rhrLift.push(Math.round((after - before) * 10) / 10);
    }
  }
  return out;
}

/**
 * The trailing average of one nightly number: for each day, the mean of the nights with data in the
 * `window` days ending that day, or null when fewer than `min` of them have data. Used to draw a
 * calm trend line through noisy nights (HRV swings a lot night to night).
 */
export function rollingMean(
  days: WearableDay[],
  pick: (d: WearableDay) => number | null | undefined,
  dates: string[],
  window = 7,
  min = 3,
): (number | null)[] {
  const byDate = new Map(days.map((d) => [d.date, pick(d)]));
  return dates.map((date) => {
    const vals: number[] = [];
    for (let i = 0; i < window; i++) {
      const v = byDate.get(addDays(date, -i));
      if (typeof v === "number" && Number.isFinite(v)) vals.push(v);
    }
    return vals.length >= min ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
  });
}

/** The average of one nightly number over [from, to], or null with fewer than `min` nights. */
export function periodMean(days: WearableDay[], pick: (d: WearableDay) => number | null | undefined, from: string, to: string, min = 5): number | null {
  const vals = days.filter((d) => d.date >= from && d.date <= to).map(pick).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  return vals.length >= min ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
}
