import { addDays, diffDays } from "./dates.js";
import { dailyWeights, type WeightEntry } from "./body.js";
import { fatFloorG, LIMITS, type GoalState, type WeightMode } from "./goals.js";
import { workoutKcal, type Workout } from "./workouts.js";
import type { GainStatus } from "./pregnancyGain.js";

/**
 * Targets that update themselves (docs/PRD.md → M8). Pure functions, shared by the app and the API.
 *
 * The daily calorie target is built in five steps, each one a number she can see:
 *   1. Burn, from the formula: resting burn from lean mass (Katch-McArdle, 370 + 21.6 × lean kg), plus
 *      the last 14 days' average activity burn (Oura's active calories, or logged workouts) counted at
 *      75% because wearables tend to overestimate, plus digestion (the total divided by 0.9).
 *   2. Corrected by what she's learned: once there are enough weigh-ins and food logs, the burn that
 *      her own intake and weight trend imply (learnBurn) is blended in, more as the evidence grows.
 *   3. Smoothed: the burn estimate moves at most 100 kcal in any 7 days.
 *   4. Today, live: the steady estimate assumes a typical day of movement. As the day goes on it's
 *      replaced by what she has actually burned so far (Oura's active calories, workouts) plus a typical
 *      amount for the hours Oura hasn't counted yet, so a big day raises the target and a quiet one
 *      lowers it (by at most 400). Lowering needs Oura to say how far its count reaches, so a ring that
 *      hasn't synced since lunch is never read as a quiet afternoon. A raise holds until midnight; only
 *      a deleted workout can take it back. The floors below still win.
 *   5. The day's mode on top: minus up to 250 on a small-deficit day; in pregnancy, the trimester extra
 *      plus a gentle nudge from the weight-gain range (shared/pregnancyGain.ts), never below burn.
 *      Mode changes apply at once, because they come from goal 1.
 * Then the floors win over everything: food never below 35 kcal per kg of lean mass plus that day's
 * workouts, protein never below 1.4 g per kg of goal weight, fat never below 25% of calories.
 *
 * Claude can propose targets (weekly, or after a big change). clampProposal() holds a proposal to the
 * same floors and modes before anything is saved or shown.
 */

export const TARGET_RULES = {
  katchBase: 370,
  katchPerKg: 21.6,
  /** Waking hours, for spreading a typical day's movement across the day. */
  dayStartHour: 7,
  dayEndHour: 22,
  /** Today's live activity can move the target at most this far from a typical day, either way. */
  maxTodayDownKcal: 400,
  maxTodayUpKcal: 1200,
  /** Wearables and workout logs tend to overestimate burn. */
  activityDiscount: 0.75,
  activityDays: 14,
  /** Digestion (thermic effect of food): burn = (resting + activity) / 0.9. */
  digestion: 0.9,
  maxMovePerWeekKcal: 100,
  kcalPerLb: 3500,
  /** Learned burn needs this many logged days in the window, and this many to be trusted fully. */
  learnMinDays: 14,
  learnFullDays: 28,
  learnWindowDays: 28,
  /** A logged day under this is treated as incomplete (a forgotten meal), not as eating that little. */
  completeDayKcal: 1000,
  /** The learned correction is capped, so a few bad logs can't swing the target far. */
  maxCorrectionKcal: 500,
  /** Extra kcal a day by trimester (common US guidance: none in the first, ~340 second, ~450 third). */
  pregnancyExtra: [0, 340, 450] as const,
  /** Protein also follows lean mass: at least this much per kg of DEXA lean mass. */
  proteinPerKgLean: 2.0,
  fatPct: 30,
  carbMinG: 130,
  /**
   * Pregnancy: carbs held to 90–150 g a day, the moderate range Lily Nichols suggests in Real Food for
   * Pregnancy, instead of whatever calories are left. Calories above that go to fat; carbs never drop
   * under 90 g unless fat is already at its floor.
   */
  pregnancyCarbG: [90, 150] as const,
  /** On a maintenance day the range is the target ± this. */
  maintenanceBand: 100,
  /** An AI proposal can nudge the burn estimate at most this far from the code's number. */
  maxAiAdjustKcal: 200,
} as const;

export interface LearnedBurn {
  /** kcal a day her intake and weight trend imply she burns. */
  kcal: number;
  /** Days with a complete food log in the window. */
  days: number;
  /** 0..1, how much the target leans on it (grows from 14 to 28 logged days). */
  weight: number;
}

/**
 * Her actual burn, from the last 4 weeks: mean intake on fully logged days, minus the energy the
 * weight trend says went into or out of storage (3,500 kcal per lb, least-squares slope over every
 * morning weigh-in in the window). Needs 14 logged days and 8 weigh-ins spread over 14 days.
 */
export function learnBurn(weights: WeightEntry[], intake: Map<string, number>, today: string): LearnedBurn | null {
  const from = addDays(today, -(TARGET_RULES.learnWindowDays - 1));
  const days = [...intake.entries()].filter(([d, k]) => d >= from && d <= today && k >= TARGET_RULES.completeDayKcal);
  if (days.length < TARGET_RULES.learnMinDays) return null;
  const pts = dailyWeights(weights).filter((d) => d.date >= from && d.date <= today);
  if (pts.length < 8 || diffDays(pts.at(-1)!.date, pts[0].date) < 14) return null;
  const xs = pts.map((p) => diffDays(p.date, from));
  const mx = xs.reduce((s, x) => s + x, 0) / xs.length;
  const my = pts.reduce((s, p) => s + p.lb, 0) / pts.length;
  let sxy = 0, sxx = 0;
  pts.forEach((p, i) => { sxy += (xs[i] - mx) * (p.lb - my); sxx += (xs[i] - mx) ** 2; });
  const lbPerDay = sxx ? sxy / sxx : 0;
  const meanIntake = days.reduce((s, [, k]) => s + k, 0) / days.length;
  const kcal = Math.round(meanIntake - lbPerDay * TARGET_RULES.kcalPerLb);
  const weight = Math.min(1, Math.max(0, (days.length - TARGET_RULES.learnMinDays) / (TARGET_RULES.learnFullDays - TARGET_RULES.learnMinDays)) * 0.5 + 0.5);
  return { kcal, days: days.length, weight: Math.round(weight * 100) / 100 };
}

export interface TargetInputs {
  state: Pick<GoalState, "weightMode" | "limits" | "headline">;
  /** Average daily activity burn over the last 14 days, before the discount (null = no data). */
  activityKcal: number | null;
  /** Workout burn logged for the day itself (raises that day's floor). */
  todayWorkoutKcal: number;
  learned: LearnedBurn | null;
  /** Trimester (1-3) when pregnant. */
  trimester?: 1 | 2 | 3 | null;
  /** An accepted AI nudge to the burn estimate (clamped to ±200). */
  aiAdjustKcal?: number | null;
  /** An accepted AI protein target (held between the floor and the code's target + 30 g). */
  aiProteinG?: number | null;
  /** Saved burn estimates from the last 7 days (not today), for smoothing. */
  recentBurns: number[];
  /** Active calories burned so far today (Oura), before the discount. Null = no data for today yet. */
  todayActiveSoFarKcal?: number | null;
  /**
   * How far into today Oura's count reaches (clock hour, from the ring's last sync). Known, it lets a
   * quiet day lower the target: the hours Oura hasn't seen yet are filled with a typical amount, so a
   * ring that hasn't synced since lunch never reads as a quiet afternoon. Null = not known: only up.
   */
  todayActiveThroughHour?: number | null;
  /** Her local time of day, in hours (e.g. 14.5). Null = treat as a typical whole day. */
  localHour?: number | null;
  /** The highest today's-movement raise already shown today; a live day never goes below it. */
  todayAdjustHeldKcal?: number | null;
  /** Pregnancy only: the weight-gain nudge (shared/pregnancyGain.ts). */
  gainNudgeKcal?: number | null;
}

export interface TargetParts {
  restingKcal: number;
  activityKcal: number;
  formulaBurnKcal: number;
  learnedKcal: number | null;
  learnedWeight: number;
  aiAdjustKcal: number;
  /** The steady burn estimate (a typical day), after learning and smoothing. */
  burnKcal: number;
  /** Today's movement: burned so far plus a typical amount for the hours left (raw, before the discount). */
  todayActivityKcal: number;
  /** How far today's movement moves the target from a typical day (never below 0 while the day is live). */
  todayAdjustKcal: number;
  /** Logged workout calories today, so a later recompute can tell a deleted workout from a stale Oura count. */
  todayWorkoutKcal?: number;
  /** Pregnancy weight-gain nudge included in modeAdjustKcal. */
  gainNudgeKcal: number;
  modeAdjustKcal: number;
  floorKcal: number;
  leanKg: number;
  leanEstimated: boolean;
  /** The day's first burn estimate: later recomputes that day are smoothed against it too, so they can't add up. */
  dayStartBurnKcal?: number;
}

export interface Targets {
  kcal: number;
  /** The range shown on the day view: deficit day = target up to maintenance; otherwise target ± 100. */
  rangeLow: number;
  rangeHigh: number;
  proteinG: number;
  proteinFloorG: number;
  carbsG: number;
  /** Pregnancy: the carb range to aim inside (90–150 g); otherwise null and carbsG is the target. */
  carbRangeG?: [number, number] | null;
  fatG: number;
  fatFloorG: number;
  mode: WeightMode;
  parts: TargetParts;
  /** Pregnancy only: how weight gain is tracking against the typical range. */
  gain?: GainStatus | null;
}

const round10 = (v: number) => Math.round(v / 10) * 10;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Resting burn from lean mass (Katch-McArdle). */
export const restingBurn = (leanKg: number) => Math.round(TARGET_RULES.katchBase + TARGET_RULES.katchPerKg * leanKg);

/** Hold a new burn estimate within 100 kcal of every estimate saved in the last 7 days. */
export function smoothBurn(estimate: number, recent: number[]): number {
  if (!recent.length) return estimate;
  const lo = Math.max(...recent) - TARGET_RULES.maxMovePerWeekKcal;
  const hi = Math.min(...recent) + TARGET_RULES.maxMovePerWeekKcal;
  return lo > hi ? Math.round((lo + hi) / 2) : Math.round(clamp(estimate, lo, hi));
}

/** Split calories into protein, fat and carbs, with every floor held. */
export function macros(kcal: number, proteinTargetG: number, proteinFloorG: number, pregnant = false) {
  const proteinG = Math.max(proteinTargetG, proteinFloorG);
  const fatMin = fatFloorG(kcal);
  let fatG = Math.max(fatMin, Math.round((kcal * TARGET_RULES.fatPct) / 100 / 9));
  let carbsG = Math.round((kcal - proteinG * 4 - fatG * 9) / 4);
  const [carbLo, carbHi] = pregnant ? TARGET_RULES.pregnancyCarbG : [TARGET_RULES.carbMinG, Infinity];
  // Pregnancy: carbs past the top of the range move to fat.
  if (carbsG > carbHi) {
    carbsG = carbHi;
    fatG = Math.round((kcal - proteinG * 4 - carbsG * 4) / 9);
  }
  // If carbs would drop under the minimum, take it back from fat down to its floor.
  if (carbsG < carbLo && fatG > fatMin) {
    const give = Math.min(fatG - fatMin, Math.ceil(((carbLo - carbsG) * 4) / 9));
    fatG -= give;
    carbsG = Math.round((kcal - proteinG * 4 - fatG * 9) / 4);
  }
  return { proteinG, fatG, fatFloorG: fatMin, carbsG: Math.max(0, carbsG) };
}

/**
 * Today's movement so far plus a typical amount for the waking hours left. At 7am it's a typical day;
 * by 10pm it's what she actually did. Without Oura for today (the ring hasn't synced yet): a typical
 * day, raised by any workout she logged, never lowered on a guess.
 */
export function todayActivity(input: Pick<TargetInputs, "activityKcal" | "todayActiveSoFarKcal" | "todayWorkoutKcal" | "localHour" | "todayActiveThroughHour">): number {
  const typical = input.activityKcal ?? 300;
  if (input.localHour == null) return Math.max(typical, input.todayWorkoutKcal);
  const { dayStartHour: a, dayEndHour: b } = TARGET_RULES;
  // The rest of the day, counted from where Oura's data stops (never later than the clock).
  const through = input.todayActiveThroughHour != null ? Math.min(input.todayActiveThroughHour, input.localHour) : input.localHour;
  const left = clamp((b - through) / (b - a), 0, 1);
  if (input.todayActiveSoFarKcal == null) return Math.round(Math.max(typical, input.todayWorkoutKcal + typical * left));
  const soFar = Math.max(input.todayActiveSoFarKcal, input.todayWorkoutKcal);
  return Math.round(soFar + typical * left);
}

/** The day's targets. Returns null until there's a weight (or a goal weight) to estimate lean mass from. */
export function computeTargets(input: TargetInputs): Targets | null {
  const { limits, weightMode } = input.state;
  if (limits.leanKg === null || limits.calorieFloorKcal === null) return null;
  const leanKg = limits.leanKg;
  const resting = restingBurn(leanKg);
  // No activity data yet: assume a light day (300 kcal) rather than none, so the target isn't punishing.
  const activity = Math.round((input.activityKcal ?? 300) * TARGET_RULES.activityDiscount);
  const formula = Math.round((resting + activity) / TARGET_RULES.digestion);
  const learned = input.learned;
  const correction = learned ? clamp(learned.kcal - formula, -TARGET_RULES.maxCorrectionKcal, TARGET_RULES.maxCorrectionKcal) * learned.weight : 0;
  const ai = clamp(input.aiAdjustKcal ?? 0, -TARGET_RULES.maxAiAdjustKcal, TARGET_RULES.maxAiAdjustKcal);
  const burn = smoothBurn(Math.round(formula + correction + ai), input.recentBurns);
  const live = todayActivity(input);
  const rawAdjust = clamp(Math.round(((live - (input.activityKcal ?? 300)) * TARGET_RULES.activityDiscount) / TARGET_RULES.digestion),
    -TARGET_RULES.maxTodayDownKcal, TARGET_RULES.maxTodayUpKcal);
  // A raise already shown today holds. Otherwise a quiet day lowers the target (at most 400), but only
  // when Oura says how far its count reaches; without that, a stale count could look quiet, so only up.
  const held = Math.min(TARGET_RULES.maxTodayUpKcal, Math.round(input.todayAdjustHeldKcal ?? 0));
  const canLower = input.todayActiveThroughHour != null && input.todayActiveSoFarKcal != null && held <= 0;
  const todayAdjust = input.localHour == null ? rawAdjust
    : canLower ? rawAdjust
    : Math.max(rawAdjust, 0, held);
  const nudge = weightMode === "pregnancy" ? Math.round(input.gainNudgeKcal ?? 0) : 0;
  // In pregnancy the nudge can trim the trimester extra but never take the day below burn.
  const modeAdjust = weightMode === "deficit" ? -limits.maxDeficitKcal
    : weightMode === "pregnancy" ? Math.max(0, (input.trimester ? TARGET_RULES.pregnancyExtra[input.trimester - 1] : 0) + nudge)
    : 0;
  const floor = limits.calorieFloorKcal + Math.max(0, Math.round(input.todayWorkoutKcal));
  const dayBurn = burn + todayAdjust;
  const kcal = round10(Math.max(floor, dayBurn + modeAdjust));
  const codeProtein = Math.max(limits.proteinTargetG ?? 0, Math.round(TARGET_RULES.proteinPerKgLean * leanKg));
  const proteinTarget = input.aiProteinG ? clamp(Math.round(input.aiProteinG), limits.proteinFloorG ?? 0, codeProtein + 30) : codeProtein;
  const m = macros(kcal, proteinTarget, limits.proteinFloorG ?? 0, weightMode === "pregnancy");
  const maintenance = Math.max(kcal, round10(dayBurn + Math.max(0, modeAdjust)));
  const rangeLow = weightMode === "deficit" ? kcal : Math.max(floor, kcal - TARGET_RULES.maintenanceBand);
  const rangeHigh = weightMode === "deficit" ? maintenance : kcal + TARGET_RULES.maintenanceBand;
  return {
    kcal, rangeLow: round10(rangeLow), rangeHigh: round10(rangeHigh),
    proteinG: m.proteinG, proteinFloorG: limits.proteinFloorG ?? 0, carbsG: m.carbsG, fatG: m.fatG, fatFloorG: m.fatFloorG,
    carbRangeG: weightMode === "pregnancy" ? [...TARGET_RULES.pregnancyCarbG] : null,
    mode: weightMode,
    parts: {
      restingKcal: resting, activityKcal: activity, formulaBurnKcal: formula,
      learnedKcal: learned?.kcal ?? null, learnedWeight: learned?.weight ?? 0, aiAdjustKcal: Math.round(ai),
      burnKcal: burn, todayActivityKcal: live, todayAdjustKcal: todayAdjust,
      todayWorkoutKcal: Math.round(input.todayWorkoutKcal), gainNudgeKcal: nudge,
      modeAdjustKcal: modeAdjust, floorKcal: floor, leanKg, leanEstimated: limits.leanEstimated,
    },
  };
}

/** A saved target row (one per day, kept as history). */
export interface TargetRow {
  date: string;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  burnEstimate: number;
  mode: WeightMode;
  reason: string;
  inputs: Targets;
}

const fmt = (v: number) => v.toLocaleString("en-US");

/**
 * Why the target moved since the last saved one, in one line ("Target is now 1,900, up 50, because
 * your new DEXA shows more lean mass"). Picks the part that moved most. Null when nothing changed.
 */
export function explainChange(prev: Targets | null, next: Targets): string | null {
  if (!prev) return `Target set at ${fmt(next.kcal)} kcal${next.parts.leanEstimated ? ", from your weight until a DEXA is loaded" : ", from your DEXA lean mass"}.`;
  const d = next.kcal - prev.kcal;
  const pd = next.proteinG - prev.proteinG;
  if (d === 0 && pd === 0) return null;
  const a = prev.parts, b = next.parts;
  const causes: [number, string][] = [
    [b.modeAdjustKcal - a.modeAdjustKcal - ((b.gainNudgeKcal ?? 0) - (a.gainNudgeKcal ?? 0)), next.mode === "deficit" ? "small-deficit days have started"
      : next.mode === "pregnancy" ? "you're eating for a pregnancy now"
      : prev.mode === "deficit" ? "today is a maintenance day" : "today's mode changed"],
    [b.restingKcal - a.restingKcal, b.leanKg > a.leanKg ? (a.leanEstimated && !b.leanEstimated ? "your DEXA shows more lean mass than Bloom estimated" : "your new DEXA shows more lean mass")
      : !b.leanEstimated ? "your new DEXA shows less lean mass" : "your weight trend moved"],
    [b.activityKcal - a.activityKcal, b.activityKcal > a.activityKcal ? "you've been more active lately" : "you've been less active lately"],
    [(b.todayAdjustKcal ?? 0) - (a.todayAdjustKcal ?? 0), (b.todayAdjustKcal ?? 0) > (a.todayAdjustKcal ?? 0) ? "you've moved more today"
      : "a workout was taken off today"],
    [(b.gainNudgeKcal ?? 0) - (a.gainNudgeKcal ?? 0), (b.gainNudgeKcal ?? 0) > (a.gainNudgeKcal ?? 0) ? "your weight gain is under the typical range" : "your weight gain is over the typical range"],
    [(b.learnedKcal === null ? 0 : (b.learnedKcal - b.formulaBurnKcal) * b.learnedWeight) - (a.learnedKcal === null ? 0 : (a.learnedKcal - a.formulaBurnKcal) * a.learnedWeight),
      "your food logs and weight trend show you burn more than the formula guessed"],
    [b.aiAdjustKcal - a.aiAdjustKcal, "of the weekly review"],
    // Only the workout part of the floor; a floor that moved with lean mass is the DEXA's doing.
    [(b.floorKcal - LIMITS.floorKcalPerKgLean * b.leanKg) - (a.floorKcal - LIMITS.floorKcalPerKgLean * a.leanKg), "today's workout raised your floor"],
  ];
  causes.sort((x, y) => Math.abs(y[0]) - Math.abs(x[0]));
  let [amount, why] = causes[0];
  if (why.includes("burn more") && amount < 0) why = "your food logs and weight trend show you burn less than the formula guessed";
  if (d === 0) return `Protein target is now ${next.proteinG} g, because ${b.leanKg !== a.leanKg ? "your lean mass changed" : "your goal weight changed"}.`;
  if (Math.abs(amount) < 1) why = "the numbers behind it were updated";
  return `Target is now ${fmt(next.kcal)}, ${d > 0 ? "up" : "down"} ${fmt(Math.abs(d))}, because ${why}.`;
}

export interface Proposal {
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  reasoning: string;
}

/**
 * Hold an AI proposal to the rules: calories inside the day's range widened by the AI allowance and
 * never below the floor (or below the deficit's limit), protein never below its floor, fat never
 * below 25%, carbs whatever is left (held to 90–150 g in pregnancy, the rest to fat). Also says whether it's small enough to apply without asking.
 */
export function clampProposal(p: Partial<Proposal>, t: Targets): { proposal: Proposal; clamped: string[]; small: boolean } {
  const clamped: string[] = [];
  // In pregnancy a proposal can only add: the code's number already sits at or above burn.
  const lowest = t.mode === "pregnancy" ? Math.max(t.parts.floorKcal, t.kcal)
    : Math.max(t.parts.floorKcal, t.kcal - TARGET_RULES.maxAiAdjustKcal, t.mode === "deficit" ? t.parts.burnKcal - LIMITS.maxDeficitKcal : t.parts.burnKcal - TARGET_RULES.maxAiAdjustKcal);
  const highest = t.kcal + TARGET_RULES.maxAiAdjustKcal;
  let kcal = Number.isFinite(Number(p.kcal)) ? Math.round(Number(p.kcal)) : t.kcal;
  if (kcal < lowest) { clamped.push(`calories raised to ${fmt(round10(lowest))}`); kcal = lowest; }
  if (kcal > highest) { clamped.push(`calories held to ${fmt(highest)}`); kcal = highest; }
  kcal = round10(kcal);
  let proteinG = Number.isFinite(Number(p.proteinG)) ? Math.round(Number(p.proteinG)) : t.proteinG;
  if (proteinG < t.proteinFloorG) { clamped.push(`protein raised to its floor, ${t.proteinFloorG} g`); proteinG = t.proteinFloorG; }
  proteinG = Math.min(proteinG, Math.round((kcal * 0.4) / 4));
  const fatMin = fatFloorG(kcal);
  let fatG = Number.isFinite(Number(p.fatG)) ? Math.round(Number(p.fatG)) : t.fatG;
  if (fatG < fatMin) { clamped.push(`fat raised to 25% of calories, ${fatMin} g`); fatG = fatMin; }
  let carbsG = Math.max(0, Math.round((kcal - proteinG * 4 - fatG * 9) / 4));
  if (t.mode === "pregnancy") {
    const [lo, hi] = TARGET_RULES.pregnancyCarbG;
    if (carbsG > hi) { carbsG = hi; fatG = Math.round((kcal - proteinG * 4 - carbsG * 4) / 9); }
    else if (carbsG < lo && fatG > fatMin) {
      fatG = Math.max(fatMin, fatG - Math.ceil(((lo - carbsG) * 4) / 9));
      carbsG = Math.max(0, Math.round((kcal - proteinG * 4 - fatG * 9) / 4));
    }
  }
  const reasoning = typeof p.reasoning === "string" ? p.reasoning.slice(0, 1200) : "";
  return {
    proposal: { kcal, proteinG, carbsG, fatG, reasoning },
    clamped,
    small: Math.abs(kcal - t.kcal) <= TARGET_RULES.maxMovePerWeekKcal && Math.abs(proteinG - t.proteinG) <= 10,
  };
}

/** One line from the coach for the food day view, tied to the mode. Plain, never "over". */
export function foodLine(t: Targets | null, eaten: { kcal: number; proteinG: number }, hour: number): string {
  if (!t) return "Log your weight once and Bloom can set a calorie range for you.";
  const proteinLeft = Math.max(0, Math.round(t.proteinG - eaten.proteinG));
  if (eaten.kcal === 0) {
    return t.mode === "deficit" ? `A small-deficit day: ${fmt(t.rangeLow)} to ${fmt(t.rangeHigh)} kcal, with protein first.`
      : t.mode === "pregnancy" ? `Eating for two-ish: about ${fmt(t.kcal)} kcal, with protein, folate and iron in the mix.`
      : `A maintenance day: about ${fmt(t.rangeLow)} to ${fmt(t.rangeHigh)} kcal, nothing to restrict.`;
  }
  if (eaten.kcal > t.rangeHigh) return "Above today's range, which is fine now and then. The weekly picture is what counts.";
  if (eaten.kcal >= t.rangeLow) return proteinLeft > 15 ? `In your range. ${proteinLeft} g of protein would round the day out.` : "In your range, protein covered. Nicely done.";
  if (hour >= 19 && eaten.kcal < t.parts.floorKcal) return `If you're done for the day, a snack with some protein would bring you up to your floor of ${fmt(t.parts.floorKcal)}.`;
  return proteinLeft > 0 ? `About ${fmt(Math.round((t.rangeLow - eaten.kcal) / 10) * 10)} kcal and ${proteinLeft} g of protein still to go today.` : "Protein covered. The rest of the day is open.";
}

/**
 * Average daily activity burn over the 14 days before `today`: Oura's active calories where it has
 * the day (it already includes workouts and steps). Without Oura, a light 250 kcal for daily life plus
 * the logged workouts. Null when there's nothing at all.
 */
export function averageActivity(
  today: string,
  workouts: Workout[],
  wearable: { date: string; activeKcal?: number | null }[],
): number | null {
  const from = addDays(today, -TARGET_RULES.activityDays);
  const oura = wearable.filter((w) => w.date >= from && w.date < today && w.activeKcal != null);
  if (oura.length >= 3) return Math.round(oura.reduce((s, w) => s + (w.activeKcal ?? 0), 0) / oura.length);
  const recent = workouts.filter((w) => w.date >= from && w.date < today);
  if (!recent.length) return null;
  return Math.round(250 + recent.reduce((s, w) => s + workoutKcal(w), 0) / TARGET_RULES.activityDays);
}
