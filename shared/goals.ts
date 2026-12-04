import { phaseFor, type CycleModel, type Phase } from "./cycle.js";
import { addDays, isISODate, prettyDate } from "./dates.js";
import type { Prediction } from "./prediction.js";
import { activePregnancy } from "./pregnancy.js";
import type { DayLog, Settings } from "./types.js";

/**
 * The goal engine. Pure functions, shared by the app and the API.
 *
 * Goals are ranked, but the hard rules here don't depend on the order: conceiving and carrying a
 * pregnancy always wins, whatever rank it's shown at. A higher goal can pause a lower one, never the
 * reverse. Every screen and every AI prompt reads goalState() instead of working the rules out again,
 * and the server clamps any number the AI returns to `limits`.
 *
 * The rules (docs/PRD.md → Goals and Guardrails):
 * - A small deficit (at most 250 kcal) only from the period to the fertile window, i.e. the
 *   menstrual and follicular phases. Maintenance from the window through test day and a late period,
 *   and whenever Bloom can't tell where the cycle is. When the day's prediction (shared/prediction.ts)
 *   puts the window earlier than the cycle engine, or says ovulation has already happened, the earlier
 *   call wins: the prediction can only end a deficit sooner, never extend one.
 * - The whole first cycle after a pregnancy loss is maintenance.
 * - Hard stops: a positive (or faint) test, a pregnancy, or a loss turns weight loss off at once.
 *   It stays off until she turns it back on (which moves the weight-loss goal's `started` date past
 *   the event).
 * - Rate cap: if the 14-day trend is dropping faster than 0.5 lb a week, the deficit goes to zero.
 * - Once the weight-loss target is reached, the set point takes over: maintenance inside its band,
 *   and the same small deficit (same phases, same stops) only when the trend is above the band.
 * - Body composition informs advice and never sets a calorie target.
 * - Floors never move with the mode: calories at least 35 kcal per kg of lean mass (maintenance aims
 *   for 45), protein at least 1.4 g per kg of goal weight (target 1.6), fat at least 25% of calories.
 *   Without a DEXA, lean mass is estimated from weight at 20% body fat, which errs toward a higher floor.
 */

export type GoalKind = "conceive" | "lose" | "maintain" | "body_comp";

export interface Goal {
  id?: number;
  /** 1 = highest priority. */
  rank: number;
  kind: GoalKind;
  /** Pounds for lose and maintain; % body fat for body_comp; unused for conceive. */
  target: number | null;
  /** The set point's band in pounds (maintain only). */
  bandLow: number | null;
  bandHigh: number | null;
  active: boolean;
  /** YYYY-MM-DD the goal was (last) turned on. For weight loss, hard stops before this date are ignored. */
  started: string | null;
  /** YYYY-MM-DD the goal was met or ended. A met weight-loss goal hands over to the set point. */
  ended: string | null;
}

export const GOAL_LABEL: Record<GoalKind, string> = {
  conceive: "Conceive and carry a healthy pregnancy",
  lose: "Lose about 5 lb, gently",
  maintain: "Hold a set point",
  body_comp: "Longevity and body composition",
};

export const DEFAULT_GOALS: Goal[] = [
  { rank: 1, kind: "conceive", target: null, bandLow: null, bandHigh: null, active: true, started: null, ended: null },
  { rank: 2, kind: "lose", target: 135, bandLow: null, bandHigh: null, active: true, started: null, ended: null },
  { rank: 3, kind: "maintain", target: 135, bandLow: 133, bandHigh: 137, active: true, started: null, ended: null },
  { rank: 4, kind: "body_comp", target: 22, bandLow: null, bandHigh: null, active: true, started: null, ended: null },
];

/** Hard limits. Changing one of these is a product decision: update docs/PRD.md and the tests. */
export const LIMITS = {
  maxDeficitKcal: 250,
  maxLossLbPerWeek: 0.5,
  floorKcalPerKgLean: 35,
  maintenanceKcalPerKgLean: 45,
  proteinFloorGPerKg: 1.4,
  proteinTargetGPerKg: 1.6,
  fatMinPct: 25,
  /** Body fat assumed for the lean-mass estimate until a DEXA is loaded. */
  assumedBodyFat: 0.2,
  /**
   * Lowest body-fat target Settings accepts while the goals include conceiving. Low body fat is linked
   * to irregular or absent ovulation, so a lower target can't be saved.
   */
  minBodyFatTargetPct: 18,
} as const;

const LB_PER_KG = 2.20462;
const KINDS: GoalKind[] = ["conceive", "lose", "maintain", "body_comp"];
const DEFICIT_PHASES = new Set<Phase>(["menstrual", "follicular"]);

export type GoalMode =
  | "trying" // conceive: trying, cycle rules apply
  | "pregnant" // conceive: carrying
  | "deficit" // lose/maintain: a small deficit is allowed today
  | "maintenance" // lose/maintain: eat at maintenance today
  | "off" // turned off by a hard stop or by pregnancy
  | "done" // lose: target reached
  | "waiting" // maintain: takes over once weight loss is done
  | "hold" // maintain: active, at or near the set point
  | "informs" // body_comp: shapes advice only
  | "inactive"; // turned off in Settings

/** The day's overall weight mode, the one thing every screen and prompt keys off. */
export type WeightMode = "deficit" | "maintenance" | "pregnancy" | "none";

export interface GoalStatus {
  kind: GoalKind;
  rank: number;
  label: string;
  mode: GoalMode;
  /** One line on why it's in that mode. */
  reason: string;
}

export interface Limits {
  /** 250 on a deficit day, otherwise 0. */
  maxDeficitKcal: number;
  maxLossLbPerWeek: number;
  /** Lean mass used for the floors, and whether it's an estimate (no DEXA yet). */
  leanKg: number | null;
  leanEstimated: boolean;
  /** Food minus workout burn never goes below this (add the day's workouts on top). */
  calorieFloorKcal: number | null;
  /** Where maintenance days aim. */
  maintenanceAimKcal: number | null;
  proteinFloorG: number | null;
  proteinTargetG: number | null;
  fatMinPct: number;
}

export interface HardStop {
  kind: "positive_test" | "loss";
  date: string;
}

export interface GoalState {
  date: string;
  phase: Phase;
  weightMode: WeightMode;
  /** Short label for the mode, e.g. "Small deficit", "Maintenance". */
  headline: string;
  /** The one line Today shows. */
  line: string;
  /** Last day of the current mode, when Bloom knows it (e.g. the day before the window opens is a deficit day; this is the window's first day). */
  until: string | null;
  /** The event that has weight loss switched off, if any. */
  hardStop: HardStop | null;
  firstCycleAfterLoss: boolean;
  /** Goals sorted by rank, with conceive always first. */
  goals: GoalStatus[];
  limits: Limits;
}

export interface BodyInputs {
  /** The 7-day average weight in pounds (never a single day's number). */
  weightLb?: number | null;
  /** Lean mass from the latest DEXA, in pounds. */
  leanLb?: number | null;
  /** How fast the 14-day trend is dropping, lb per week (positive = losing). */
  lossRateLbPerWeek?: number | null;
}

export interface GoalInputs {
  goals: Goal[];
  settings: Settings;
  model: CycleModel;
  /** Day logs, for positive tests logged before pregnancy mode is turned on. */
  logs?: DayLog[];
  today: string;
  body?: BodyInputs;
  /** Today's prediction, if any. Only ever makes the cycle rules stricter. */
  prediction?: Pick<Prediction, "ovulation" | "likely" | "backup"> | null;
}

const r = Math.round;

/** Grams of fat that make up 25% of `kcal`. */
export const fatFloorG = (kcal: number) => r((kcal * LIMITS.fatMinPct) / 100 / 9);

/** Goals in priority order, conceive always first (it can't be outranked). */
export function sortGoals<T extends { kind: GoalKind; rank: number }>(goals: T[]): T[] {
  return [...goals].sort((a, b) => (a.kind === "conceive" ? -1 : b.kind === "conceive" ? 1 : a.rank - b.rank));
}

/** The latest hard stop on or after `since` (null = any time), up to today. */
function latestHardStop(input: GoalInputs, since: string | null): HardStop | null {
  const { settings, model, logs = [], today } = input;
  const events: HardStop[] = [];
  const p = settings.pregnancy;
  if (p) {
    events.push({ kind: "positive_test", date: p.positiveTestDate });
    if (p.ended && p.ended.reason !== "birth") events.push({ kind: "loss", date: p.ended.date });
  }
  if (model.afterLoss) events.push({ kind: "loss", date: model.afterLoss.start });
  for (const l of logs) {
    if (l.pregnancy_test === "positive" || l.pregnancy_test === "faint") events.push({ kind: "positive_test", date: l.date });
  }
  const live = events.filter((e) => e.date <= today && (!since || e.date >= since));
  // Latest first; on the same day a loss outranks the test that preceded it.
  live.sort((a, b) => b.date.localeCompare(a.date) || (a.kind === "loss" ? -1 : 1));
  return live[0] ?? null;
}

function limitsFor(goals: Goal[], body: BodyInputs, deficit: boolean): Limits {
  const lose = goals.find((g) => g.kind === "lose" && g.active && !g.ended);
  const maintain = goals.find((g) => g.kind === "maintain" && g.active);
  const goalLb = lose?.target ?? maintain?.target ?? body.weightLb ?? null;
  let leanKg: number | null = null;
  let leanEstimated = false;
  if (body.leanLb && body.leanLb > 0) leanKg = body.leanLb / LB_PER_KG;
  else {
    const w = body.weightLb ?? goalLb;
    if (w) {
      leanKg = (w * (1 - LIMITS.assumedBodyFat)) / LB_PER_KG;
      leanEstimated = true;
    }
  }
  const goalKg = goalLb ? goalLb / LB_PER_KG : null;
  return {
    maxDeficitKcal: deficit ? LIMITS.maxDeficitKcal : 0,
    maxLossLbPerWeek: LIMITS.maxLossLbPerWeek,
    leanKg: leanKg === null ? null : Math.round(leanKg * 10) / 10,
    leanEstimated,
    calorieFloorKcal: leanKg === null ? null : r(LIMITS.floorKcalPerKgLean * leanKg),
    maintenanceAimKcal: leanKg === null ? null : r(LIMITS.maintenanceKcalPerKgLean * leanKg),
    proteinFloorG: goalKg === null ? null : r(LIMITS.proteinFloorGPerKg * goalKg),
    proteinTargetG: goalKg === null ? null : r(LIMITS.proteinTargetGPerKg * goalKg),
    fatMinPct: LIMITS.fatMinPct,
  };
}

export function goalState(input: GoalInputs): GoalState {
  const { model, today, body = {} } = input;
  const goals = sortGoals(input.goals);
  const get = (k: GoalKind) => goals.find((g) => g.kind === k);
  const conceive = get("conceive");
  const lose = get("lose");
  const maintain = get("maintain");
  const bodyComp = get("body_comp");

  const info = phaseFor(today, model);
  // The window opens at the earliest of the engine's and the prediction's (ovulation − 5 days).
  const pred = input.prediction;
  const predWindow = pred && pred.ovulation === "not_yet"
    ? addDays([pred.likely.start, pred.backup?.start].filter((x): x is string => !!x).sort()[0], -5)
    : null;
  const windowOpens = [info.fertileStart, predWindow].filter((x): x is string => !!x).sort()[0] ?? null;
  let phase = info.phase;
  // Only the follicular stretch can be cut short; a period in progress stays a period.
  if (phase === "follicular") {
    if (pred && pred.ovulation !== "not_yet") phase = "tww_early";
    else if (windowOpens && today >= windowOpens) phase = "fertile";
  }
  const pregnant = !!activePregnancy(input.settings);
  const firstCycleAfterLoss = !!info.cycle?.firstAfterLoss && !pregnant;
  const hardStop = pregnant ? latestHardStop(input, null) : latestHardStop(input, lose?.started ?? null);
  const stopPregnancy = pregnant || hardStop?.kind === "positive_test";

  const trying = !!conceive?.active && !pregnant;
  const loseDone = !!lose && (!!lose.ended || (lose.target !== null && body.weightLb != null && body.weightLb <= lose.target));
  const loseOn = !!lose?.active && !loseDone;
  const maintainOn = !!maintain?.active && (loseDone || !lose?.active);
  const aboveBand = maintainOn && body.weightLb != null && maintain!.bandHigh !== null && body.weightLb > maintain!.bandHigh;
  const tooFast = body.lossRateLbPerWeek != null && body.lossRateLbPerWeek > LIMITS.maxLossLbPerWeek;

  // Why today can't be a deficit day (first reason wins), or null if it can.
  const cycleBlock: string | null = !trying
    ? null
    : phase === "unknown" ? "Bloom doesn't know where you are in your cycle yet."
    : firstCycleAfterLoss ? "First cycle after a loss: maintenance while your body recovers."
    : DEFICIT_PHASES.has(phase) ? null
    : phase === "fertile" || phase === "ovulation" ? "Fertile window: steady eating, no new restrictions."
    : phase === "late" ? "Period due: maintenance until it comes or a test says otherwise."
    : "After ovulation: maintenance until test day, in case of an early pregnancy.";
  const block = hardStop ? "stop" : cycleBlock ? "cycle" : tooFast ? "rate" : null;

  const wantsDeficit = loseOn || aboveBand;
  const deficit = !stopPregnancy && wantsDeficit && !block;
  const weightMode: WeightMode = stopPregnancy ? "pregnancy" : !loseOn && !maintainOn ? "none" : deficit ? "deficit" : "maintenance";

  const statusOf = (g: Goal): GoalStatus => {
    const base = { kind: g.kind, rank: g.rank, label: GOAL_LABEL[g.kind] };
    if (g.kind === "conceive") {
      if (pregnant) return { ...base, mode: "pregnant", reason: "Carrying a pregnancy. Everything else is off." };
      if (!g.active) return { ...base, mode: "inactive", reason: "Turned off in Settings." };
      return { ...base, mode: "trying", reason: "Always first. The cycle decides which days can be deficit days." };
    }
    if (!g.active) return { ...base, mode: "inactive", reason: "Turned off in Settings." };
    if (g.kind === "body_comp") {
      if (stopPregnancy) return { ...base, mode: "off", reason: "Paused for pregnancy." };
      return { ...base, mode: "informs", reason: "Shapes advice (protein, strength). Never sets a calorie target." };
    }
    if (stopPregnancy) {
      return { ...base, mode: "off", reason: pregnant ? "Off for the pregnancy." : `Off since your positive test on ${prettyDate(hardStop!.date)}.` };
    }
    if (g.kind === "lose") {
      if (loseDone) return { ...base, mode: "done", reason: `Reached ${g.target} lb. The set point takes over.` };
      if (hardStop) return { ...base, mode: "off", reason: `Off since ${prettyDate(hardStop.date)}. Turn it back on when you're ready.` };
      if (deficit) return { ...base, mode: "deficit", reason: `Up to ${LIMITS.maxDeficitKcal} kcal under maintenance, period to ovulation only.` };
      return { ...base, mode: "maintenance", reason: block === "rate" ? `Losing faster than ${LIMITS.maxLossLbPerWeek} lb a week, so easing off.` : cycleBlock ?? "Maintenance today." };
    }
    // maintain
    if (!maintainOn) return { ...base, mode: "waiting", reason: `Takes over once you reach ${lose?.target ?? g.target} lb.` };
    if (deficit) return { ...base, mode: "deficit", reason: `Above ${g.bandHigh} lb, so a small nudge on deficit days.` };
    return { ...base, mode: "hold", reason: g.bandLow !== null && g.bandHigh !== null ? `Holding ${g.bandLow} to ${g.bandHigh} lb. Nothing nudges inside the band.` : "Holding steady." };
  };

  // The line for Today and when the mode ends.
  let headline: string;
  let line: string;
  let until: string | null = null;
  if (weightMode === "pregnancy") {
    headline = "Weight loss off";
    line = pregnant ? "Weight loss is off. Eating for a healthy pregnancy now." : `Weight loss is off since your positive test on ${prettyDate(hardStop!.date)}. Eating for a possible pregnancy now.`;
  } else if (weightMode === "none") {
    headline = "No weight goal";
    line = "No weight goal is on. Turn one on in Settings → Goals.";
  } else if (hardStop) {
    headline = "Weight loss off";
    line = `Weight loss has been off since ${prettyDate(hardStop.date)}. Maintenance until you turn it back on in Settings → Goals.`;
  } else if (deficit) {
    headline = "Small deficit";
    until = windowOpens && windowOpens > today ? windowOpens : null;
    line = until
      ? `Small deficit days, up to ${LIMITS.maxDeficitKcal} kcal, until your window opens ${prettyDate(until)}.`
      : `A small deficit day, up to ${LIMITS.maxDeficitKcal} kcal.`;
  } else {
    headline = "Maintenance";
    if (block === "rate" && !cycleBlock) line = `Maintenance for now: your trend is dropping faster than ${LIMITS.maxLossLbPerWeek} lb a week.`;
    else if (!cycleBlock && maintainOn) line = "Holding steady at your set point.";
    else if (phase === "unknown" && trying) line = "Maintenance until Bloom knows where you are in your cycle.";
    else if (firstCycleAfterLoss) line = "Maintenance this cycle while your body recovers.";
    else if (phase === "fertile" || phase === "ovulation") {
      until = info.testDate;
      line = "This week: maintenance. Your fertile window is open, so no new restrictions.";
    } else if (phase === "late") line = "Maintenance until your period comes or a test says otherwise.";
    else {
      until = info.testDate && info.testDate >= today ? info.testDate : info.nextPeriod;
      line = until ? `Maintenance until test day, ${prettyDate(until)}.` : "Maintenance after ovulation.";
    }
  }

  return {
    date: today,
    phase,
    weightMode,
    headline,
    line,
    until,
    hardStop: stopPregnancy || hardStop ? hardStop : null,
    firstCycleAfterLoss,
    goals: goals.map(statusOf),
    limits: limitsFor(goals, body, deficit),
  };
}

const num = (v: unknown, lo: number, hi: number): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n * 10) / 10)) : null;
};
const date = (v: unknown) => (isISODate(v) ? v : null);

/**
 * Validate goals from the client or the database: each kind exactly once (missing ones from the
 * defaults), conceive first, ranks renumbered 1..4, numbers clamped.
 */
export function cleanGoals(raw: unknown): Goal[] {
  const list = Array.isArray(raw) ? raw : [];
  const out: Goal[] = KINDS.map((kind) => {
    const d = DEFAULT_GOALS.find((g) => g.kind === kind)!;
    const x = list.find((g: any) => g && g.kind === kind) as any;
    if (!x) return { ...d };
    const weight = kind === "lose" || kind === "maintain";
    let lo = kind === "maintain" ? num(x.bandLow, 70, 400) : null;
    let hi = kind === "maintain" ? num(x.bandHigh, 70, 400) : null;
    if (lo !== null && hi !== null && lo > hi) [lo, hi] = [hi, lo];
    return {
      id: Number.isInteger(x.id) ? x.id : undefined,
      rank: Number.isFinite(Number(x.rank)) ? Number(x.rank) : d.rank,
      kind,
      target: kind === "conceive" ? null : weight ? num(x.target, 70, 400) : num(x.target, LIMITS.minBodyFatTargetPct, 50),
      bandLow: lo,
      bandHigh: hi,
      active: x.active !== false,
      started: date(x.started),
      ended: date(x.ended),
    };
  });
  return sortGoals(out).map((g, i) => ({ ...g, rank: i + 1 }));
}
