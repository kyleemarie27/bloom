import { addDays } from "./dates";
import { weeklyRate, type WeightEntry } from "./body";
import { LIMITS } from "./goals";
import { TARGET_RULES } from "./targets";

/**
 * Energy balance in a word: is she trending toward loss, maintenance or gain? From her food log against
 * her burn when the last week is logged well enough, otherwise from the two-week weight trend. Never
 * shows her weight, and never praises going faster than the plan.
 */
export interface Balance {
  trend: "down" | "steady" | "up";
  word: string;
  sub: string;
  /** Daily intake minus burn for the logged days of the last week (oldest first), for the sparkline. */
  series: number[];
  source: "food" | "weight";
  /** Average kcal a day above (+) or below (−) her burn, when from food. */
  kcalPerDay: number | null;
  /** True when the pace is past the plan's limits (a bigger deficit or a faster loss than allowed). */
  pastPlan: boolean;
}

const STEADY_KCAL = 150;
const STEADY_LB = 0.2;
const MIN_FOOD_DAYS = 4;
const WORD = { down: "Easing down", steady: "Holding", up: "Building" } as const;
const round10 = (v: number) => Math.round(v / 10) * 10;

export function energyBalance(input: {
  intake: Map<string, number>;
  burnKcal: number | null;
  weights: WeightEntry[];
  today: string;
}): Balance | null {
  const { intake, burnKcal, weights, today } = input;
  // The last 7 full days; today is still being eaten.
  if (burnKcal) {
    const series: number[] = [];
    for (let d = addDays(today, -7); d < today; d = addDays(d, 1)) {
      const k = intake.get(d);
      if (k != null && k >= TARGET_RULES.completeDayKcal) series.push(k - burnKcal);
    }
    if (series.length >= MIN_FOOD_DAYS) {
      const mean = series.reduce((a, b) => a + b, 0) / series.length;
      const trend = Math.abs(mean) < STEADY_KCAL ? "steady" : mean < 0 ? "down" : "up";
      const n = round10(Math.abs(mean));
      const pastPlan = mean < -LIMITS.maxDeficitKcal - 100;
      const sub = trend === "steady"
        ? "about even with your burn"
        : trend === "down"
          ? pastPlan ? `about ${n} under, more than the plan asks` : `about ${n} kcal a day under`
          : `about ${n} kcal a day over`;
      return { trend, word: WORD[trend], sub, series, source: "food", kcalPerDay: Math.round(mean), pastPlan };
    }
  }
  const rate = weeklyRate(weights, today);
  if (rate == null) return null;
  const trend = Math.abs(rate) < STEADY_LB ? "steady" : rate > 0 ? "down" : "up";
  const pastPlan = rate > LIMITS.maxLossLbPerWeek + 0.2;
  const sub = pastPlan ? "faster than the plan asks" : "by your two-week trend";
  return { trend, word: WORD[trend], sub, series: [], source: "weight", kcalPerDay: null, pastPlan };
}
