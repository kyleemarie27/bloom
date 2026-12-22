import { describe, expect, it } from "vitest";
import { CAFFEINE_LIMIT_MG, DRINKS, caffeineDay, caffeineLine, caffeineWeek, drinkItem } from "../shared/caffeine";
import type { Meal, MealItem } from "../shared/food";

const item = (caffeineMg: number | null, name = "x"): MealItem => ({
  name, amount: null, kcal: 0, proteinG: 0, carbsG: 0, fatG: 0, fiberG: 0, micros: { caffeineMg }, confidence: null,
});

describe("caffeine", () => {
  it("uses 200 mg a day", () => {
    expect(CAFFEINE_LIMIT_MG).toBe(200);
  });

  it("adds up the day and counts what's left", () => {
    const d = caffeineDay([item(75), item(47), item(null), item(0)]);
    expect(d.mg).toBe(122);
    expect(d.left).toBe(78);
    expect(d.past).toBe(false);
    expect(d.drinks).toBe(2);
    expect(d.frac).toBeCloseTo(0.61, 2);
  });

  it("goes past the limit without a negative 'left'", () => {
    const d = caffeineDay([item(310)]);
    expect(d.past).toBe(true);
    expect(d.left).toBe(0);
    expect(d.frac).toBeGreaterThan(1);
    expect(d.line).toBe("110 mg past 200 today. Decaf, herbal tea or water from here.");
  });

  it("keeps the words plain: no 'over budget', no 'too much'", () => {
    for (const mg of [0, 10, 150, 180, 199, 200, 201, 500]) {
      const l = caffeineLine(mg);
      expect(l).not.toMatch(/over budget|too much|bad|warning|exceed/i);
    }
    expect(caffeineLine(0)).toBe("No caffeine logged today.");
    expect(caffeineLine(200)).toMatch(/Right at 200/);
    expect(caffeineLine(150)).toMatch(/About 50 mg left/);
  });

  it("builds a week, oldest first, with empty days at 0", () => {
    const meals: Meal[] = [
      { date: "2026-12-22", slot: "breakfast", source: "tap", items: [item(235)] },
      { date: "2026-12-20", slot: "snack", source: "say", items: [item(47), item(28)] },
    ];
    const w = caffeineWeek(meals, "2026-12-22");
    expect(w).toHaveLength(7);
    expect(w[0].date).toBe("2026-12-16");
    expect(w.at(-1)).toEqual({ date: "2026-12-22", mg: 235 });
    expect(w.find((d) => d.date === "2026-12-20")!.mg).toBe(75);
    expect(w.find((d) => d.date === "2026-12-21")!.mg).toBe(0);
  });

  it("turns a picked drink into a loggable item, clamping an edited number", () => {
    const drip = DRINKS.find((d) => d.key === "drip16")!;
    expect(drinkItem(drip).micros.caffeineMg).toBe(310);
    expect(drinkItem(drip, -5).micros.caffeineMg).toBe(0);
    expect(drinkItem(drip, 5000).micros.caffeineMg).toBe(1000);
    expect(new Set(DRINKS.map((d) => d.key)).size).toBe(DRINKS.length);
  });
});
