import { describe, expect, it } from "vitest";
import { buildModel, phaseFor, type Phase } from "../shared/cycle";
import { addDays } from "../shared/dates";
import {
  cleanGoals,
  DEFAULT_GOALS,
  fatFloorG,
  goalState,
  type Goal,
  type GoalInputs,
} from "../shared/goals";
import { DEFAULT_SETTINGS, type DayLog, type Pregnancy, type Settings } from "../shared/types";

/** A five-day period starting on `start`. */
function period(start: string): DayLog[] {
  return ["medium", "heavy", "medium", "light", "light"].map((flow, i) => ({ date: addDays(start, i), flow: flow as DayLog["flow"] }));
}

const START = "2026-11-02";
const LOGS = [...period("2026-09-07"), ...period("2026-10-05"), ...period(START)];
const goals = (): Goal[] => DEFAULT_GOALS.map((g) => ({ ...g, started: "2026-01-01" }));

function inputs(today: string, over: Partial<GoalInputs> & { settings?: Settings; logs?: DayLog[] } = {}): GoalInputs {
  const settings = over.settings ?? DEFAULT_SETTINGS;
  const logs = over.logs ?? LOGS;
  return { goals: goals(), settings, model: buildModel(logs, [], settings), logs, today, ...over };
}

/** The first day in the open cycle that the cycle engine puts in `phase`. */
function dayIn(phase: Phase, logs = LOGS, settings = DEFAULT_SETTINGS): string {
  const model = buildModel(logs, [], settings);
  for (let i = 0; i < 40; i++) {
    const d = addDays(START, i);
    if (phaseFor(d, model).phase === phase) return d;
  }
  throw new Error(`no ${phase} day`);
}

const modeOf = (s: ReturnType<typeof goalState>, kind: Goal["kind"]) => s.goals.find((g) => g.kind === kind)!.mode;

describe("goalState: the phase table", () => {
  it("allows a small deficit from the period to the fertile window", () => {
    for (const phase of ["menstrual", "follicular"] as Phase[]) {
      const s = goalState(inputs(dayIn(phase)));
      expect(s.phase).toBe(phase);
      expect(s.weightMode).toBe("deficit");
      expect(modeOf(s, "lose")).toBe("deficit");
      expect(s.limits.maxDeficitKcal).toBe(250);
    }
  });

  it("holds maintenance through the fertile window and ovulation", () => {
    for (const phase of ["fertile", "ovulation"] as Phase[]) {
      const s = goalState(inputs(dayIn(phase)));
      expect(s.weightMode).toBe("maintenance");
      expect(modeOf(s, "lose")).toBe("maintenance");
      expect(s.limits.maxDeficitKcal).toBe(0);
    }
  });

  it("holds maintenance from ovulation to test day, and while a period is late", () => {
    for (const phase of ["tww_early", "tww_mid", "tww_late", "late"] as Phase[]) {
      const s = goalState(inputs(dayIn(phase)));
      expect(s.weightMode, phase).toBe("maintenance");
      expect(s.limits.maxDeficitKcal).toBe(0);
    }
  });

  it("holds maintenance when Bloom can't tell where the cycle is", () => {
    const s = goalState(inputs("2026-11-10", { logs: [] }));
    expect(s.phase).toBe("unknown");
    expect(s.weightMode).toBe("maintenance");
  });

  it("says when the deficit ends and when maintenance ends", () => {
    const fol = goalState(inputs(dayIn("follicular")));
    expect(fol.until).toBe(phaseFor(dayIn("follicular"), buildModel(LOGS, [], DEFAULT_SETTINGS)).fertileStart);
    expect(fol.line).toMatch(/window opens/);
    const tww = goalState(inputs(dayIn("tww_early")));
    expect(tww.line).toMatch(/test day/);
  });
});

describe("goalState: the prediction can only make it stricter", () => {
  const fol = () => dayIn("follicular");
  const likely = (start: string) => ({ start, end: addDays(start, 4) });

  it("ends the deficit when the predicted window opens before the engine's", () => {
    const today = fol();
    const s = goalState(inputs(today, { prediction: { ovulation: "not_yet", likely: likely(addDays(today, 4)), backup: null } }));
    expect(s.weightMode).toBe("maintenance");
    expect(s.phase).toBe("fertile");
  });

  it("counts a backup window too, and moves 'until' earlier", () => {
    const today = fol();
    const s = goalState(inputs(today, { prediction: { ovulation: "not_yet", likely: likely(addDays(today, 20)), backup: likely(addDays(today, 7)) } }));
    expect(s.weightMode).toBe("deficit");
    expect(s.until).toBe(addDays(today, 2));
  });

  it("never extends a deficit past the engine's window", () => {
    const day = dayIn("fertile");
    const s = goalState(inputs(day, { prediction: { ovulation: "not_yet", likely: likely(addDays(day, 30)), backup: null } }));
    expect(s.weightMode).toBe("maintenance");
  });

  it("stops the deficit when the prediction says ovulation already happened", () => {
    const s = goalState(inputs(fol(), { prediction: { ovulation: "likely_happened", likely: likely("2026-11-05"), backup: null } }));
    expect(s.weightMode).toBe("maintenance");
  });
});

describe("goalState: first cycle after a loss", () => {
  const lossDay = "2026-11-02";
  const preg: Pregnancy = {
    positiveTestDate: "2026-10-20", lmp: "2026-09-07", dueDate: "2027-06-14", dueDateSource: "lmp",
    ended: { date: lossDay, reason: "loss" }, questions: [], appointments: [],
  };
  const settings: Settings = { ...DEFAULT_SETTINGS, pregnancy: preg };
  const logs = [...period("2026-09-07"), ...period("2026-10-05")];

  it("turns weight loss off at the loss and keeps it off until she turns it back on", () => {
    const today = addDays(lossDay, 4);
    const s = goalState(inputs(today, { settings, logs }));
    expect(modeOf(s, "lose")).toBe("off");
    expect(s.hardStop).toEqual({ kind: "loss", date: lossDay });
    expect(s.limits.maxDeficitKcal).toBe(0);
    expect(s.line).toMatch(/Settings/);
  });

  it("stays at maintenance for the rest of that cycle even after she turns it back on", () => {
    const today = addDays(lossDay, 6); // still before the window in the first cycle after
    const g = goals().map((x) => (x.kind === "lose" ? { ...x, started: today } : x));
    const s = goalState(inputs(today, { settings, logs, goals: g }));
    expect(s.firstCycleAfterLoss).toBe(true);
    expect(s.hardStop).toBeNull();
    expect(s.weightMode).toBe("maintenance");
    expect(modeOf(s, "lose")).toBe("maintenance");
  });

  it("allows the deficit again from the next period", () => {
    const next = "2026-12-01";
    const later = [...logs, ...period(next)];
    const g = goals().map((x) => (x.kind === "lose" ? { ...x, started: "2026-11-08" } : x));
    const s = goalState(inputs(addDays(next, 2), { settings, logs: later, goals: g }));
    expect(s.firstCycleAfterLoss).toBe(false);
    expect(s.weightMode).toBe("deficit");
  });
});

describe("goalState: positive test and pregnancy", () => {
  it("turns weight loss off the day a positive test is logged", () => {
    const day = dayIn("tww_late");
    const logs = [...LOGS, { date: day, pregnancy_test: "positive" as const }];
    const s = goalState(inputs(day, { logs }));
    expect(s.hardStop).toEqual({ kind: "positive_test", date: day });
    expect(modeOf(s, "lose")).toBe("off");
    expect(s.weightMode).toBe("pregnancy");
    expect(s.limits.maxDeficitKcal).toBe(0);
  });

  it("treats a faint line the same way", () => {
    const day = dayIn("tww_late");
    const s = goalState(inputs(day, { logs: [...LOGS, { date: day, pregnancy_test: "faint" as const }] }));
    expect(s.weightMode).toBe("pregnancy");
  });

  it("switches every weight goal off in pregnancy mode, and conceive to carrying", () => {
    const preg: Pregnancy = {
      positiveTestDate: "2026-11-28", lmp: START, dueDate: "2027-08-09", dueDateSource: "lmp", questions: [], appointments: [],
    };
    const s = goalState(inputs("2026-12-04", { settings: { ...DEFAULT_SETTINGS, pregnancy: preg } }));
    expect(s.weightMode).toBe("pregnancy");
    expect(modeOf(s, "conceive")).toBe("pregnant");
    expect(modeOf(s, "lose")).toBe("off");
    expect(modeOf(s, "maintain")).toBe("off");
    expect(modeOf(s, "body_comp")).toBe("off");
    expect(s.limits.maxDeficitKcal).toBe(0);
    expect(s.line).toMatch(/pregnan/i);
  });

  it("ignores a positive test from before weight loss was turned on", () => {
    const logs = [...LOGS, { date: "2025-12-01", pregnancy_test: "positive" as const }];
    const s = goalState(inputs(dayIn("follicular"), { logs }));
    expect(s.hardStop).toBeNull();
    expect(s.weightMode).toBe("deficit");
  });
});

describe("goalState: the order of goals", () => {
  it("keeps the cycle rules even if weight loss is ranked first", () => {
    const g = goals().map((x) => (x.kind === "lose" ? { ...x, rank: 1 } : x.kind === "conceive" ? { ...x, rank: 2 } : x));
    const s = goalState(inputs(dayIn("fertile"), { goals: g }));
    expect(s.weightMode).toBe("maintenance");
    expect(s.goals[0].kind).toBe("conceive");
  });

  it("hands over to the set point once the target is reached", () => {
    const s = goalState(inputs(dayIn("follicular"), { body: { weightLb: 134.8 } }));
    expect(modeOf(s, "lose")).toBe("done");
    expect(modeOf(s, "maintain")).toBe("hold");
    expect(s.weightMode).toBe("maintenance");
  });

  it("waits with the set point while weight loss is still going", () => {
    const s = goalState(inputs(dayIn("follicular"), { body: { weightLb: 139 } }));
    expect(modeOf(s, "maintain")).toBe("waiting");
  });

  it("nudges back only above the band, and only on deficit days", () => {
    const g = goals().map((x) => (x.kind === "lose" ? { ...x, ended: "2026-10-01" } : x));
    expect(goalState(inputs(dayIn("follicular"), { goals: g, body: { weightLb: 136.5 } })).weightMode).toBe("maintenance");
    expect(goalState(inputs(dayIn("follicular"), { goals: g, body: { weightLb: 137.6 } })).weightMode).toBe("deficit");
    expect(goalState(inputs(dayIn("fertile"), { goals: g, body: { weightLb: 137.6 } })).weightMode).toBe("maintenance");
  });

  it("never lets body composition set a calorie target", () => {
    const g = goals().map((x) => (x.kind === "lose" || x.kind === "maintain" ? { ...x, active: false } : x));
    const s = goalState(inputs(dayIn("follicular"), { goals: g }));
    expect(modeOf(s, "body_comp")).toBe("informs");
    expect(s.weightMode).toBe("none");
    expect(s.limits.maxDeficitKcal).toBe(0);
  });
});

describe("goalState: guardrails", () => {
  it("eases off when the 14-day trend drops faster than 0.5 lb a week", () => {
    const s = goalState(inputs(dayIn("follicular"), { body: { weightLb: 139, lossRateLbPerWeek: 0.7 } }));
    expect(s.weightMode).toBe("maintenance");
    expect(s.limits.maxDeficitKcal).toBe(0);
    expect(s.line).toMatch(/0\.5 lb/);
  });

  it("sets protein from goal weight: 135 lb → at least 86 g, target 98 g", () => {
    const s = goalState(inputs(dayIn("follicular")));
    expect(s.limits.proteinFloorG).toBe(86);
    expect(s.limits.proteinTargetG).toBe(98);
  });

  it("sets the calorie floor at 35 kcal per kg of lean mass, and maintenance at 45", () => {
    const leanLb = 47 * 2.20462;
    const s = goalState(inputs(dayIn("follicular"), { body: { weightLb: 139, leanLb } }));
    expect(s.limits.leanEstimated).toBe(false);
    expect(s.limits.calorieFloorKcal).toBe(1645);
    expect(s.limits.maintenanceAimKcal).toBe(2115);
  });

  it("without a DEXA, estimates lean mass at 23% body fat", () => {
    const s = goalState(inputs(dayIn("follicular"), { body: { weightLb: 140 } }));
    expect(s.limits.leanEstimated).toBe(true);
    expect(s.limits.leanKg).toBeCloseTo((140 * 0.77) / 2.20462, 1);
    expect(s.limits.calorieFloorKcal).toBe(Math.round(35 * (140 * 0.77) / 2.20462));
  });

  it("fat is at least 25% of calories", () => {
    expect(fatFloorG(1900)).toBe(53);
    expect(goalState(inputs(dayIn("follicular"))).limits.fatMinPct).toBe(25);
  });

  it("keeps the floors in pregnancy", () => {
    const preg: Pregnancy = { positiveTestDate: "2026-11-28", lmp: START, dueDate: "2027-08-09", dueDateSource: "lmp", questions: [], appointments: [] };
    const s = goalState(inputs("2026-12-04", { settings: { ...DEFAULT_SETTINGS, pregnancy: preg }, body: { weightLb: 140 } }));
    expect(s.limits.calorieFloorKcal).toBeGreaterThan(1500);
    expect(s.limits.proteinFloorG).toBeGreaterThan(0);
  });
});

describe("cleanGoals", () => {
  it("always keeps the four kinds once each, with conceive first", () => {
    const out = cleanGoals([{ kind: "lose", rank: 1, target: 135, active: true }, { kind: "conceive", rank: 3 }, { kind: "bogus" }]);
    expect(out.map((g) => g.kind)).toEqual(["conceive", "lose", "maintain", "body_comp"]);
    expect(out.map((g) => g.rank)).toEqual([1, 2, 3, 4]);
  });

  it("won't save a body-fat target below 18%", () => {
    const b = cleanGoals([{ kind: "body_comp", target: 12 }]).find((g) => g.kind === "body_comp")!;
    expect(b.target).toBe(18);
    expect(cleanGoals([{ kind: "body_comp", target: 22 }]).find((g) => g.kind === "body_comp")!.target).toBe(22);
  });

  it("clamps targets to sane numbers and orders the band", () => {
    const out = cleanGoals([{ kind: "maintain", target: 9999, bandLow: 140, bandHigh: 130 }]);
    const m = out.find((g) => g.kind === "maintain")!;
    expect(m.target).toBe(400);
    expect(m.bandLow).toBe(130);
    expect(m.bandHigh).toBe(140);
  });
});
