import { describe, expect, it } from "vitest";
import { buildBodyContext } from "../src/lib/askContext";

const item = (name: string, kcal: number, proteinG = 20) => ({ name, amount: null, kcal, proteinG, carbsG: 30, fatG: 10, fiberG: 5, micros: {}, confidence: 1 });
const base = {
  today: "2026-12-07",
  meals: [{ date: "2026-12-07", slot: "breakfast", items: [item("Greek yogurt", 220)], source: "say" }, { date: "2026-12-06", slot: "dinner", items: [item("Salmon", 600), item("Rice", 500)], source: "say" }] as any,
  tags: [{ date: "2026-12-06", name: "Alcohol", amount: 2 }] as any,
  workouts: [{ date: "2026-12-06", type: "walk", minutes: 20, kcal: 90, source: "oura" }] as any,
  weights: [{ date: "2026-12-06", lb: 138.4 }] as any,
  wearable: [{ date: "2026-12-07", tempDev: 0.2, rhr: 55, respRate: 14.8, hrv: 48, sleepScore: 78, activeKcal: 210, activeTargetKcal: 650 }] as any,
  targets: null, goalInfo: null, scans: [], patterns: [],
};

describe("Ask's view of her body and habits", () => {
  it("lays out food, labels, workouts, weight and Oura day by day, in US units", () => {
    const c = buildBodyContext({ ...base, pregnant: false });
    const y = c.last14Days.find((d) => d.date === "2026-12-06") as any;
    expect(y.food.kcal).toBe(1100);
    expect(y.food.meals[0]).toMatch(/dinner: Salmon/);
    expect(y.labels).toEqual(["Alcohol 2 drinks"]);
    expect(y.workouts[0].type).toBe("walk");
    expect(y.weightLb).toBe(138.4);
    const t = c.last14Days.find((d) => d.date === "2026-12-07") as any;
    expect(t.oura.tempVsBaselineF).toBe(0.4);
    expect(t.oura.breathsPerMin).toBe(14.8);
    expect(t.oura.moveGoalKcal).toBe(650);
    expect(t.food.completeLog).toBe(false);
  });
  it("leaves weight out in pregnancy", () => {
    const c = buildBodyContext({ ...base, pregnant: true });
    expect(c.last14Days.some((d: any) => d.weightLb)).toBe(false);
    expect(c.weightTrend).toBeNull();
  });
});
