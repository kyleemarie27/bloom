import { describe, expect, it } from "vitest";
import { energyBalance } from "../shared/balance";
import { addDays } from "../shared/dates";

const today = "2026-12-06";
const days = (kcal: number[]) => new Map(kcal.map((k, i) => [addDays(today, -7 + i), k]));

describe("energy balance", () => {
  it("reads a gentle deficit from the food log", () => {
    const b = energyBalance({ intake: days([1800, 1750, 1850, 1800, 1700]), burnKcal: 2000, weights: [], today })!;
    expect(b.trend).toBe("down");
    expect(b.word).toBe("Easing down");
    expect(b.source).toBe("food");
    expect(b.pastPlan).toBe(false);
  });
  it("calls small differences steady", () => {
    expect(energyBalance({ intake: days([2050, 1950, 2000, 2100]), burnKcal: 2000, weights: [], today })!.trend).toBe("steady");
  });
  it("never cheers a deficit past the plan", () => {
    const b = energyBalance({ intake: days([1300, 1350, 1400, 1300]), burnKcal: 2000, weights: [], today })!;
    expect(b.pastPlan).toBe(true);
    expect(b.sub).toMatch(/more than the plan asks/);
  });
  it("ignores today and half-logged days, then falls back to the weight trend", () => {
    const intake = new Map([[today, 2600], [addDays(today, -1), 400], [addDays(today, -2), 1900]]);
    const weights = Array.from({ length: 10 }, (_, i) => ({ date: addDays(today, -13 + i), lb: 150 + i * 0.1 }));
    const b = energyBalance({ intake, burnKcal: 2000, weights: weights as any, today })!;
    expect(b.source).toBe("weight");
    expect(b.trend).toBe("up");
  });
  it("has nothing to say without data", () => {
    expect(energyBalance({ intake: new Map(), burnKcal: 2000, weights: [], today })).toBeNull();
  });
});
