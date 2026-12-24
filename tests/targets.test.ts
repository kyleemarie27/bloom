import { describe, expect, it } from "vitest";
import { addDays } from "../shared/dates";
import type { Limits, WeightMode } from "../shared/goals";
import {
  clampProposal, computeTargets, explainChange, foodLine, learnBurn, restingBurn, smoothBurn, TARGET_RULES, todayActivity, type TargetInputs, type Targets,
} from "../shared/targets";

const limits = (leanKg: number, mode: WeightMode): Limits => ({
  maxDeficitKcal: mode === "deficit" ? 250 : 0, maxLossLbPerWeek: 0.5, leanKg, leanEstimated: false,
  calorieFloorKcal: Math.round(35 * leanKg), maintenanceAimKcal: Math.round(45 * leanKg),
  proteinFloorG: 86, proteinTargetG: 98, fatMinPct: 25,
});
const input = (o: Partial<TargetInputs> & { lean?: number; mode?: WeightMode } = {}): TargetInputs => ({
  state: { weightMode: o.mode ?? "maintenance", limits: limits(o.lean ?? 49, o.mode ?? "maintenance"), headline: "" },
  activityKcal: 400, todayWorkoutKcal: 0, learned: null, recentBurns: [], ...o,
});

/** A seeded random number generator, so the noisy simulations are the same every run. */
function rng(seed: number) {
  return () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
}

describe("computeTargets", () => {
  it("builds the target from lean mass, discounted activity and the day's mode", () => {
    const t = computeTargets(input({ activityKcal: 800 }))!;
    expect(t.parts.restingKcal).toBe(restingBurn(49));
    expect(t.parts.activityKcal).toBe(600); // 800 at 75%
    expect(t.parts.formulaBurnKcal).toBe(Math.round((restingBurn(49) + 600) / 0.9));
    const deficit = computeTargets(input({ mode: "deficit", activityKcal: 800 }))!;
    expect(deficit.kcal).toBe(Math.round((t.parts.burnKcal - 250) / 10) * 10);
    expect(deficit.rangeHigh).toBe(Math.round(t.parts.burnKcal / 10) * 10);
    expect(t.proteinG).toBe(98);
    expect(t.fatG * 9).toBeGreaterThanOrEqual(t.kcal * 0.25 - 9);
  });

  it("adds the pregnancy extra in the second and third trimesters only", () => {
    const base = computeTargets(input({ mode: "pregnancy", trimester: 1 }))!;
    expect(computeTargets(input({ mode: "pregnancy", trimester: 2 }))!.kcal - base.kcal).toBeCloseTo(340, -1);
    expect(computeTargets(input({ mode: "pregnancy", trimester: 3 }))!.kcal - base.kcal).toBeCloseTo(450, -1);
  });

  it("never goes below the calorie floor plus the day's workouts, whatever the inputs", () => {
    // A tiny burn estimate, a deficit day, a learned burn far below, and a 600 kcal workout.
    const t = computeTargets(input({ mode: "deficit", lean: 55, activityKcal: 0, todayWorkoutKcal: 600,
      learned: { kcal: 900, days: 28, weight: 1 }, aiAdjustKcal: -5000 }))!;
    expect(t.parts.floorKcal).toBe(Math.round(35 * 55) + 600);
    expect(t.kcal).toBeGreaterThanOrEqual(t.parts.floorKcal);
    expect(t.rangeLow).toBeGreaterThanOrEqual(t.parts.floorKcal);
    expect(t.proteinG).toBeGreaterThanOrEqual(86);
  });

  it("returns nothing until there's a weight to estimate lean mass from", () => {
    expect(computeTargets({ ...input(), state: { weightMode: "maintenance", headline: "", limits: { ...limits(49, "maintenance"), leanKg: null, calorieFloorKcal: null } } })).toBeNull();
  });
});

describe("smoothing: the burn estimate moves at most 100 kcal a week", () => {
  it("holds a new estimate within 100 of every saved one in the last 7 days", () => {
    expect(smoothBurn(2600, [2000, 2010, 2020])).toBe(2100);
    expect(smoothBurn(1400, [2000, 2010, 2020])).toBe(1920);
    expect(smoothBurn(2050, [2000])).toBe(2050);
  });

  it("never moves more than 100 kcal in any 7 days and never crosses a floor, across 120 days of extreme inputs", () => {
    const rand = rng(7);
    const saved: { date: string; burn: number; kcal: number; floor: number; mode: WeightMode }[] = [];
    const start = "2026-01-01";
    for (let i = 0; i < 120; i++) {
      const date = addDays(start, i);
      const recent = saved.filter((s) => s.date >= addDays(date, -7)).map((s) => s.burn);
      // Lean mass jumps between 35 and 65 kg, activity between 0 and 2,500, learned burn anywhere.
      const lean = 35 + Math.floor(rand() * 4) * 10;
      const t = computeTargets(input({
        lean, mode: "maintenance", activityKcal: rand() * 2500, todayWorkoutKcal: 0,
        learned: rand() < 0.5 ? { kcal: Math.round(1000 + rand() * 3000), days: 28, weight: 1 } : null, recentBurns: recent,
      }))!;
      saved.push({ date, burn: t.parts.burnKcal, kcal: t.kcal, floor: t.parts.floorKcal, mode: t.mode });
      expect(t.kcal).toBeGreaterThanOrEqual(t.parts.floorKcal);
    }
    for (let i = 0; i < saved.length; i++) {
      const week = saved.slice(Math.max(0, i - 7), i + 1).map((s) => s.burn);
      expect(Math.max(...week) - Math.min(...week), saved[i].date).toBeLessThanOrEqual(TARGET_RULES.maxMovePerWeekKcal);
    }
    // When the floor isn't the binding number, the target moves with the burn: at most 100 a week.
    const free = saved.filter((s) => s.kcal > s.floor + 10);
    expect(free.length).toBeGreaterThan(20);
  });
});

describe("learnBurn: what her own logs say she burns", () => {
  /** Simulate `days` days of eating `eat` kcal (logged with error) while truly burning `trueBurn`. */
  function simulate(days: number, trueBurn: number, eat: number, waterNoiseLb: number, logError: number, seed = 1) {
    const rand = rng(seed);
    const start = "2026-03-01";
    const weights: { date: string; lb: number; takenAt: null; source: string }[] = [];
    const intake = new Map<string, number>();
    let fat = 140;
    for (let i = 0; i < days; i++) {
      const date = addDays(start, i);
      const ate = eat + (rand() - 0.5) * 300;
      fat += (ate - trueBurn) / 3500;
      intake.set(date, Math.round(ate + (rand() - 0.5) * 2 * logError));
      if (i % 7 !== 3) weights.push({ date, lb: Math.round((fat + (rand() - 0.5) * 2 * waterNoiseLb) * 10) / 10, takenAt: null, source: "manual" });
    }
    return { weights, intake, today: addDays(start, days - 1) };
  }

  it("needs two weeks of food logs and weigh-ins before it says anything", () => {
    const s = simulate(10, 2150, 1950, 0, 0);
    expect(learnBurn(s.weights, s.intake, s.today)).toBeNull();
  });

  it("finds the true burn exactly from clean data", () => {
    const s = simulate(21, 2150, 1950, 0, 0);
    const l = learnBurn(s.weights, s.intake, s.today)!;
    expect(Math.abs(l.kcal - 2150)).toBeLessThan(25);
  });

  it("converges on the true burn after 3 weeks of noisy sample data, where the formula was 300 off", () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const s = simulate(21, 2150, 1900, 0.8, 150, seed);
      const l = learnBurn(s.weights, s.intake, s.today)!;
      expect(Math.abs(l.kcal - 2150), `seed ${seed}: ${l.kcal}`).toBeLessThan(150);
      expect(l.days).toBe(21);
    }
    // And the target follows it: a formula that guessed 1,850 moves toward 2,150, not away.
    const s = simulate(21, 2150, 1900, 0.8, 150, 9);
    const learned = learnBurn(s.weights, s.intake, s.today)!;
    const without = computeTargets(input({ lean: 47, activityKcal: 250 }))!;
    const withIt = computeTargets(input({ lean: 47, activityKcal: 250, learned }))!;
    expect(Math.abs(withIt.parts.burnKcal - 2150)).toBeLessThan(Math.abs(without.parts.burnKcal - 2150));
  });

  it("ignores days that look half-logged", () => {
    const s = simulate(21, 2150, 1950, 0, 0);
    for (const d of [...s.intake.keys()].slice(0, 10)) s.intake.set(d, 400);
    expect(learnBurn(s.weights, s.intake, s.today)).toBeNull(); // only 11 complete days left
  });
});

describe("AI proposals are clamped on the server", () => {
  const t = computeTargets(input({ mode: "deficit" }))!;

  it("raises calories below the floor or the deficit limit, and protein below its floor", () => {
    const { proposal, clamped } = clampProposal({ kcal: 900, proteinG: 40, fatG: 10, reasoning: "Cut hard" }, t);
    expect(proposal.kcal).toBeGreaterThanOrEqual(t.parts.floorKcal);
    expect(proposal.kcal).toBeGreaterThanOrEqual(t.parts.burnKcal - 250 - 10);
    expect(proposal.proteinG).toBe(86);
    expect(proposal.fatG * 9).toBeGreaterThanOrEqual(proposal.kcal * 0.25 - 9);
    expect(clamped.length).toBe(3);
  });

  it("holds a big increase to 200 above the code's target", () => {
    expect(clampProposal({ kcal: 4000, proteinG: 120, fatG: 80 }, t).proposal.kcal).toBe(t.kcal + 200);
  });

  it("lets a small move inside the limits apply on its own, and asks about a bigger one", () => {
    expect(clampProposal({ kcal: t.kcal + 50, proteinG: t.proteinG, fatG: t.fatG }, t).small).toBe(true);
    expect(clampProposal({ kcal: t.kcal + 180, proteinG: t.proteinG, fatG: t.fatG }, t).small).toBe(false);
  });
});

describe("every change explains itself", () => {
  it("names the DEXA when lean mass moved the number", () => {
    const before = computeTargets(input({ lean: 47 }))!;
    const after = computeTargets(input({ lean: 49, recentBurns: [before.parts.burnKcal] }))!;
    expect(explainChange(before, after)).toMatch(/^Target is now [\d,]+, up \d+, because your new DEXA shows more lean mass\.$/);
  });

  it("names the mode when a deficit day starts, and says nothing when nothing moved", () => {
    const m = computeTargets(input({ activityKcal: 800 }))!;
    const d = computeTargets(input({ mode: "deficit", activityKcal: 800, recentBurns: [m.parts.burnKcal] }))!;
    expect(explainChange(m, d)).toMatch(/down 250, because small-deficit days have started/);
    expect(explainChange(m, m)).toBeNull();
  });
});

describe("the coach's food line", () => {
  const t: Targets = computeTargets(input())!;
  it("never says over budget, and never shows a judgment word", () => {
    const lines = [0, 900, t.rangeLow + 10, t.rangeHigh + 400].flatMap((kcal) => [8, 20].map((h) => foodLine(t, { kcal, proteinG: 40 }, h)));
    for (const l of lines) expect(l).not.toMatch(/over budget|too much|bad|exceed|cheat/i);
  });
});

describe("the floor caps the deficit", () => {
  it("on a quiet day the deficit shrinks rather than crossing the floor", () => {
    const m = computeTargets(input({ activityKcal: 0 }))!;
    const d = computeTargets(input({ mode: "deficit", activityKcal: 0 }))!;
    expect(d.kcal).toBe(Math.round(d.parts.floorKcal / 10) * 10);
    expect(m.kcal - d.kcal).toBeLessThan(250);
  });
});

describe("recomputing several times in one day", () => {
  it("can't add up past 100: each recompute is held to the day's first estimate too", () => {
    const first = computeTargets(input({ activityKcal: 400, recentBurns: [] }))!;
    let burn = first.parts.burnKcal;
    for (let i = 0; i < 5; i++) {
      // Each recompute sees a much higher estimate (a big accepted review, a burst of activity).
      const t = computeTargets(input({ activityKcal: 400 + (i + 1) * 400, aiAdjustKcal: 200, recentBurns: [first.parts.burnKcal] }))!;
      burn = t.parts.burnKcal;
    }
    expect(burn - first.parts.burnKcal).toBeLessThanOrEqual(100);
  });
});

describe("today, live: the target follows the day's movement", () => {
  const typical = 400;
  it("starts the morning at a typical day and ends the evening at what actually happened", () => {
    expect(todayActivity({ activityKcal: typical, todayActiveSoFarKcal: 20, todayWorkoutKcal: 0, localHour: 7 })).toBe(420);
    expect(todayActivity({ activityKcal: typical, todayActiveSoFarKcal: 900, todayWorkoutKcal: 0, localHour: 22 })).toBe(900);
    expect(todayActivity({ activityKcal: typical, todayActiveSoFarKcal: 150, todayWorkoutKcal: 0, localHour: 22 })).toBe(150);
  });

  it("assumes a usual day until Oura reports today, never a lower one", () => {
    expect(todayActivity({ activityKcal: typical, todayActiveSoFarKcal: null, todayWorkoutKcal: 0, localHour: 19 })).toBe(typical);
    expect(todayActivity({ activityKcal: typical, todayActiveSoFarKcal: null, todayWorkoutKcal: 350, localHour: 19 })).toBe(430);
  });

  it("moves the need up for a 20-minute walk once Oura has it", () => {
    const before = computeTargets(input({ activityKcal: typical, todayActiveSoFarKcal: 160, localHour: 13 }))!;
    const after = computeTargets(input({ activityKcal: typical, todayActiveSoFarKcal: 260, localHour: 13 }))!;
    expect(after.kcal).toBeGreaterThan(before.kcal);
    expect(after.parts.todayAdjustKcal - before.parts.todayAdjustKcal).toBe(83);
  });

  it("raises the target hour by hour on a big day, never below the floor", () => {
    const at = (hour: number, soFar: number) => computeTargets(input({ activityKcal: typical, todayActiveSoFarKcal: soFar, localHour: hour }))!;
    const morning = at(8, 30), noon = at(12, 500), evening = at(20, 1000);
    expect(noon.kcal).toBeGreaterThan(morning.kcal);
    expect(evening.kcal).toBeGreaterThan(noon.kcal);
    expect(evening.kcal).toBeGreaterThanOrEqual(evening.parts.floorKcal);
    // The steady part doesn't move with the day; only today's adjustment does.
    expect(evening.parts.burnKcal).toBe(morning.parts.burnKcal);
  });

  it("never lowers a live day: a quiet or not-yet-synced day stays at a typical day", () => {
    const at = (hour: number, soFar: number) => computeTargets(input({ activityKcal: typical, todayActiveSoFarKcal: soFar, localHour: hour }))!;
    const morning = at(8, 30);
    // Oura still says 80 at 9pm (the ring hasn't synced since lunch): no cut.
    const stale = at(21, 80);
    expect(stale.parts.todayAdjustKcal).toBe(0);
    expect(stale.kcal).toBe(morning.kcal);
    for (let h = 7; h <= 23; h++) expect(at(h, 100).parts.todayAdjustKcal).toBeGreaterThanOrEqual(0);
  });

  it("lowers a quiet day once Oura says how far its count reaches, by at most 400", () => {
    const at = (hour: number, soFar: number, through: number | null) =>
      computeTargets(input({ activityKcal: typical, todayActiveSoFarKcal: soFar, localHour: hour, todayActiveThroughHour: through }))!;
    const usual = at(8, 0, null);
    // Synced at 9pm with only 80 active kcal: a quiet day, so the target comes down.
    const quiet = at(21, 80, 21);
    expect(quiet.parts.todayAdjustKcal).toBeLessThan(0);
    expect(quiet.kcal).toBeLessThan(usual.kcal);
    expect(quiet.parts.todayAdjustKcal).toBeGreaterThanOrEqual(-400);
    // The same 80 at 9pm, but the ring last synced at noon: the afternoon is filled with a typical
    // amount, so it isn't read as a quiet day.
    expect(at(21, 80, 12).parts.todayAdjustKcal).toBeGreaterThan(quiet.parts.todayAdjustKcal);
    // Without coverage it never goes down.
    expect(at(21, 80, null).parts.todayAdjustKcal).toBe(0);
  });

  it("never takes a lowered day under the floor, even in pregnancy", () => {
    const t = computeTargets(input({ mode: "pregnancy", trimester: 1, activityKcal: typical, todayActiveSoFarKcal: 0, localHour: 22, todayActiveThroughHour: 22 }))!;
    expect(t.kcal).toBeGreaterThanOrEqual(t.parts.floorKcal);
  });

  it("holds a raise already shown today, even as the hours left shrink", () => {
    const at = (hour: number, soFar: number, held?: number) =>
      computeTargets(input({ activityKcal: typical, todayActiveSoFarKcal: soFar, localHour: hour, todayAdjustHeldKcal: held }))!;
    const afterWalk = at(11, 500);
    expect(afterWalk.parts.todayAdjustKcal).toBeGreaterThan(0);
    // Same Oura count four hours later: on its own the raise would shrink; held, it stays.
    expect(at(15, 500).parts.todayAdjustKcal).toBeLessThan(afterWalk.parts.todayAdjustKcal);
    const held = at(15, 500, afterWalk.parts.todayAdjustKcal);
    expect(held.parts.todayAdjustKcal).toBe(afterWalk.parts.todayAdjustKcal);
    expect(held.kcal).toBe(afterWalk.kcal);
    // A bigger day still goes above what was held.
    expect(at(18, 1400, afterWalk.parts.todayAdjustKcal).parts.todayAdjustKcal).toBeGreaterThan(afterWalk.parts.todayAdjustKcal);
  });

  it("explains a move that came from today's movement", () => {
    const a = computeTargets(input({ activityKcal: typical, todayActiveSoFarKcal: 100, localHour: 9 }))!;
    const b = computeTargets(input({ activityKcal: typical, todayActiveSoFarKcal: 800, localHour: 13 }))!;
    expect(explainChange(a, b)).toMatch(/because you've moved more today/);
  });
});

describe("pregnancy: eat for a healthy gain, never a deficit", () => {
  it("never goes below the day's burn, even when gain is over the range", () => {
    const t1 = computeTargets(input({ mode: "pregnancy", trimester: 1, gainNudgeKcal: -150 }))!;
    expect(t1.parts.modeAdjustKcal).toBe(0);
    expect(t1.kcal).toBeGreaterThanOrEqual(Math.round((t1.parts.burnKcal + t1.parts.todayAdjustKcal) / 10) * 10 - 10);
    const t2 = computeTargets(input({ mode: "pregnancy", trimester: 2, gainNudgeKcal: -150 }))!;
    expect(t2.parts.modeAdjustKcal).toBe(190);
    const under = computeTargets(input({ mode: "pregnancy", trimester: 2, gainNudgeKcal: 150 }))!;
    expect(under.parts.modeAdjustKcal).toBe(490);
  });

  it("ignores the gain nudge outside pregnancy", () => {
    expect(computeTargets(input({ mode: "maintenance", gainNudgeKcal: 150 }))!.parts.modeAdjustKcal).toBe(0);
  });

  it("won't let an AI proposal take a pregnancy day below the code's number", () => {
    const t = computeTargets(input({ mode: "pregnancy", trimester: 2 }))!;
    expect(clampProposal({ kcal: t.kcal - 300, proteinG: t.proteinG, fatG: t.fatG }, t).proposal.kcal).toBe(t.kcal);
  });
});

describe("pregnancy carbs follow Lily Nichols' 90–150 g range", () => {
  const sum = (t: { proteinG: number; carbsG: number; fatG: number }) => t.proteinG * 4 + t.carbsG * 4 + t.fatG * 9;

  it("holds carbs to 150 g in every trimester and moves the rest to fat", () => {
    for (const trimester of [1, 2, 3] as const) {
      const t = computeTargets(input({ mode: "pregnancy", trimester, activityKcal: 600 }))!;
      expect(t.carbsG).toBeLessThanOrEqual(150);
      expect(t.carbsG).toBeGreaterThanOrEqual(90);
      expect(t.carbRangeG).toEqual([90, 150]);
      expect(t.fatG * 9).toBeGreaterThanOrEqual(t.kcal * 0.25 - 9);
      expect(Math.abs(sum(t) - t.kcal)).toBeLessThan(15);
    }
  });

  it("leaves other modes alone: carbs are what's left, at least 130 g", () => {
    const t = computeTargets(input({ activityKcal: 600 }))!;
    expect(t.carbRangeG).toBeNull();
    expect(t.carbsG).toBeGreaterThan(150);
  });

  it("clamps an AI proposal's carbs into the range in pregnancy", () => {
    const t = computeTargets(input({ mode: "pregnancy", trimester: 2 }))!;
    const high = clampProposal({ kcal: t.kcal, proteinG: t.proteinG, fatG: 40 }, t).proposal;
    expect(high.carbsG).toBe(150);
    expect(Math.abs(sum(high) - high.kcal)).toBeLessThan(15);
    const low = clampProposal({ kcal: t.kcal, proteinG: t.proteinG, fatG: 130 }, t).proposal;
    expect(low.carbsG).toBeGreaterThanOrEqual(90);
  });

  it("puts the range in code, not in a prompt", () => {
    expect(TARGET_RULES.pregnancyCarbG).toEqual([90, 150]);
  });
});
