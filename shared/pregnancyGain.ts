import { addDays } from "./dates.js";
import { dailyWeights, movingAverage, type WeightEntry } from "./body.js";

/**
 * Healthy weight gain in pregnancy. Pure functions, shared by the app and the API.
 *
 * Ranges follow the US guidance (Institute of Medicine, 2009; what ACOG uses), by pre-pregnancy BMI:
 *   underweight (< 18.5)   28–40 lb total, about 1.0–1.3 lb a week after the first trimester
 *   normal (18.5–24.9)     25–35 lb,        0.8–1.0 lb a week
 *   overweight (25–29.9)   15–25 lb,        0.5–0.7 lb a week
 *   obese (≥ 30)           11–20 lb,        0.4–0.6 lb a week
 * In the first trimester most people gain 1.1–4.4 lb in total (and losing a little with nausea is common).
 *
 * Bloom compares the 7-day average gain with the typical range for that week and nudges calories gently:
 * a little more food when gain is under the range, a little less of the pregnancy extra when it's over,
 * never below what she burns (no deficit in pregnancy, ever). Far outside the range is "worth
 * mentioning at your next appointment", never a diagnosis.
 */

export type BmiClass = "under" | "normal" | "over" | "obese";
export const GAIN_GUIDE: Record<BmiClass, { totalLb: [number, number]; weeklyLb: [number, number]; label: string }> = {
  under: { totalLb: [28, 40], weeklyLb: [1.0, 1.3], label: "under 18.5" },
  normal: { totalLb: [25, 35], weeklyLb: [0.8, 1.0], label: "18.5 to 24.9" },
  over: { totalLb: [15, 25], weeklyLb: [0.5, 0.7], label: "25 to 29.9" },
  obese: { totalLb: [11, 20], weeklyLb: [0.4, 0.6], label: "30 or more" },
};
export const FIRST_TRIMESTER_LB: [number, number] = [1.1, 4.4];
/** How far calories move when gain is outside the range, and when it's "worth mentioning". */
export const GAIN_NUDGE_KCAL = 150;
export const GAIN_FAR_LB = 3;

export const bmi = (lb: number, heightIn: number) => Math.round(((703 * lb) / (heightIn * heightIn)) * 10) / 10;
export const bmiClass = (b: number): BmiClass => (b < 18.5 ? "under" : b < 25 ? "normal" : b < 30 ? "over" : "obese");

/** The typical cumulative gain range at a given week of pregnancy, in pounds. */
export function gainBand(week: number, cls: BmiClass): [number, number] {
  const w = Math.max(0, Math.min(42, week));
  const [lo1, hi1] = FIRST_TRIMESTER_LB;
  if (w <= 13) return [round1((lo1 * w) / 13), round1((hi1 * w) / 13)];
  const [wl, wh] = GAIN_GUIDE[cls].weeklyLb;
  const [tl, th] = GAIN_GUIDE[cls].totalLb;
  return [round1(Math.min(tl, lo1 + (w - 13) * wl)), round1(Math.min(th, hi1 + (w - 13) * wh))];
}
const round1 = (v: number) => Math.round(v * 10) / 10;

/** Pre-pregnancy weight: the average of morning weigh-ins in the 30 days before the positive test. */
export function prePregnancyWeight(weights: WeightEntry[], positiveTestDate: string): number | null {
  const from = addDays(positiveTestDate, -30);
  const days = dailyWeights(weights).filter((d) => d.date >= from && d.date <= positiveTestDate);
  if (!days.length) return null;
  return round1(days.reduce((s, d) => s + d.lb, 0) / days.length);
}

export interface GainStatus {
  week: number;
  prePregnancyLb: number;
  bmi: number | null;
  bmiClass: BmiClass;
  /** False until her height is in Settings (the normal-BMI range is used meanwhile). */
  heightKnown: boolean;
  gainLb: number | null;
  band: [number, number];
  status: "under" | "on_track" | "over" | "unknown";
  /** Outside the range by more than 3 lb: worth mentioning at the next appointment. */
  far: boolean;
  /** Calories added (+) or taken off the pregnancy extra (−). Never takes the day below burn. */
  nudgeKcal: number;
  line: string;
}

export function gainStatus(weights: WeightEntry[], today: string, week: number, positiveTestDate: string, heightIn: number | null | undefined): GainStatus | null {
  const pre = prePregnancyWeight(weights, positiveTestDate);
  if (pre === null) return null;
  const heightKnown = !!heightIn && heightIn >= 48 && heightIn <= 84;
  const b = heightKnown ? bmi(pre, heightIn!) : null;
  const cls = b === null ? "normal" : bmiClass(b);
  const band = gainBand(week, cls);
  const avg = movingAverage(dailyWeights(weights), today);
  const gain = avg === null ? null : round1(avg - pre);
  const status = gain === null ? "unknown" : gain < band[0] ? "under" : gain > band[1] ? "over" : "on_track";
  const far = gain !== null && (gain < band[0] - GAIN_FAR_LB || gain > band[1] + GAIN_FAR_LB);
  // Early weeks: a dip from nausea is common, so only nudge up from week 10 on.
  const nudgeKcal = status === "under" && week >= 10 ? GAIN_NUDGE_KCAL : status === "over" ? -GAIN_NUDGE_KCAL : 0;
  const range = `${band[0]}–${band[1]} lb`;
  const g = gain === null ? "" : `${gain >= 0 ? "+" : "−"}${Math.abs(gain)} lb`;
  const line = status === "unknown" ? "Log your weight a few mornings this week to see how your gain is tracking."
    : status === "on_track" ? `${g} so far, right in the typical range for week ${week} (${range}).`
    : status === "under" ? `${g} so far; the typical range for week ${week} is ${range}.${week >= 10 ? " Bloom adds a little food to help." : " Early on that's common, especially with nausea."}`
    : `${g} so far; the typical range for week ${week} is ${range}. Bloom trims the pregnancy extra a little, never below what you burn.`;
  return {
    week, prePregnancyLb: pre, bmi: b, bmiClass: cls, heightKnown, gainLb: gain, band, status, far, nudgeKcal,
    line: far ? `${line} Worth mentioning at your next appointment.` : line,
  };
}
