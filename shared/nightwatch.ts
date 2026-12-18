import { addDays } from "./dates.js";
import type { WearableDay } from "./wearable.js";

/**
 * A gentle early-pregnancy watch on three overnight signals: skin temperature, breathing rate and
 * average heart rate. It never diagnoses anything; it only notices when two or more of them have
 * eased down together for several nights, so she isn't caught off guard.
 *
 * Why these three, and why "down":
 * Adaimi et al., JMIR mHealth uHealth 2025;13:e80213 (Oura Ring, 10,318 pregnancies: 5,039 term,
 * 324 preterm, 4,955 ending before 20 weeks). In healthy pregnancies, temperature trends and
 * breathing rate climb from conception to a peak around week 9, and heart rate rises to a first
 * peak at week 5. In the 28 days before a pregnancy ended early, compared with ongoing pregnancies
 * at the same gestational age, they found: time in bed falling about 2 weeks before (P<.001), total
 * sleep about 1 week before (P<.001), peak temperature trends falling about a week before (P<.001),
 * breathing rate falling about a week before (P=.019), average heart rate falling a few days before
 * (P=.005). Steps and HRV did not differ. "Most signal deflections beginning approximately 7 days
 * before the event." These are group averages; the paper reports no accuracy for one person and
 * calls the findings "preliminary and hypothesis-generating", so a dip here is a heads-up only.
 *
 * Why only weeks 5 to 10: before week 9 all three normally rise, so a joint fall stands out. After
 * about week 9 temperature and breathing rate normally ease down, so a fall would mean nothing.
 *
 * The rule: compare the last 4 nights with the 8 nights from 13 to 6 days ago (skipping 2 nights so
 * the two windows don't blur together). A signal counts as down when its recent average is lower by
 * at least its minimum step and by at least one standard deviation of its own reference nights, and
 * at least 3 of the recent nights sit below the reference average. Two or more signals down = a dip.
 */

export const WATCH_FROM_DAY = 35; // 5w 0d
export const WATCH_TO_DAY = 76; // 10w 6d
export const RECENT_NIGHTS = 4;
export const REF_FROM = 13; // days before today
export const REF_TO = 6;
export const MIN_RECENT = 3;
export const MIN_REF = 5;

export type Signal = "temp" | "resp" | "hr";

/** The smallest drop that counts, per signal: °C, breaths per minute, beats per minute. */
export const MIN_DROP: Record<Signal, number> = { temp: 0.15, resp: 0.3, hr: 2 };

const VALUE: Record<Signal, (d: WearableDay) => number | null | undefined> = {
  temp: (d) => d.tempDev,
  resp: (d) => d.respRate,
  hr: (d) => d.avgHr,
};

export interface SignalRead {
  signal: Signal;
  /** Recent average minus reference average (negative = lower now). Null when there isn't enough data. */
  change: number | null;
  down: boolean;
}

export type NightWatch =
  | { status: "off"; reason: "not-pregnant" | "too-early" | "past-window" }
  | { status: "not-enough"; reads: SignalRead[] }
  | { status: "steady"; reads: SignalRead[] }
  | { status: "dip"; reads: SignalRead[]; down: Signal[]; since: string };

export function nightWatch(days: WearableDay[], today: string, gaDay: number | null): NightWatch {
  if (gaDay == null) return { status: "off", reason: "not-pregnant" };
  if (gaDay < WATCH_FROM_DAY) return { status: "off", reason: "too-early" };
  if (gaDay > WATCH_TO_DAY) return { status: "off", reason: "past-window" };

  const recentFrom = addDays(today, -(RECENT_NIGHTS - 1));
  const refFrom = addDays(today, -REF_FROM);
  const refTo = addDays(today, -REF_TO);

  const reads: SignalRead[] = (Object.keys(VALUE) as Signal[]).map((signal) => {
    const pick = (from: string, to: string) =>
      days
        .filter((d) => d.date >= from && d.date <= to)
        .map(VALUE[signal])
        .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
    const recent = pick(recentFrom, today);
    const ref = pick(refFrom, refTo);
    if (recent.length < MIN_RECENT || ref.length < MIN_REF) return { signal, change: null, down: false };
    const refMean = mean(ref);
    const change = mean(recent) - refMean;
    const need = Math.max(MIN_DROP[signal], sd(ref));
    const below = recent.filter((v) => v < refMean).length;
    return { signal, change: round(change, signal === "temp" ? 2 : 1), down: -change >= need && below >= MIN_RECENT };
  });

  const known = reads.filter((r) => r.change !== null);
  // At least two signals must be readable, or one missing signal could hide a dip.
  if (known.length < 2) return { status: "not-enough", reads };
  const down = reads.filter((r) => r.down).map((r) => r.signal);
  if (down.length >= 2) return { status: "dip", reads, down, since: recentFrom };
  return { status: "steady", reads };
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
function sd(xs: number[]) {
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, xs.length - 1));
}
const round = (x: number, dp: number) => Math.round(x * 10 ** dp) / 10 ** dp;
