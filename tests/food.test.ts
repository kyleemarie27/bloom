import { describe, expect, it } from "vitest";
import { cleanMeal, cleanMealItem, foodKey, intakeByDay, nourish, nutrientRefs, scaleItem, topFoods, totals, type Food, type MealItem } from "../shared/food";

const egg = { name: "Egg", amount: "1 large", kcal: 72, proteinG: 6.3, carbsG: 0.4, fatG: 4.8, fiberG: 0, cholineMg: 147, folateMcg: 24, ironMg: 0.9, confidence: 0.95 };

describe("food items and meals", () => {
  it("cleans an item from Claude: numbers clamped, a question only when unsure", () => {
    const i = cleanMealItem({ ...egg, kcal: "72 kcal", proteinG: -3, confidence: 0.4, question: "How many eggs?" })!;
    expect(i).toMatchObject({ kcal: 72, proteinG: 0, question: "How many eggs?" });
    expect(cleanMealItem({ ...egg, question: "Unneeded?" })!.question).toBeNull();
    expect(cleanMealItem({ kcal: 100 })).toBeNull();
  });

  it("adds up a day, keeping unknown nutrients unknown rather than zero", () => {
    const t = totals([cleanMealItem(egg)!, cleanMealItem(egg)!, cleanMealItem({ name: "Toast", kcal: 110, proteinG: 4, carbsG: 20, fatG: 1.5, fiberG: 1 })!]);
    expect(t).toMatchObject({ kcal: 254, proteinG: 16.6, fiberG: 1 });
    expect(t.micros.cholineMg).toBe(294);
    expect(t.known).toEqual(["folateMcg", "cholineMg", "ironMg"]);
  });

  it("scales a serving, and keys foods so plurals and case meet", () => {
    expect(scaleItem(cleanMealItem(egg)!, 2)).toMatchObject({ kcal: 144, proteinG: 12.6 });
    expect(foodKey("Eggs ")).toBe(foodKey("egg"));
    expect(foodKey("Sourdough Toast")).toBe("sourdough toast");
  });

  it("refuses a meal with no date or no items, and sums intake per day", () => {
    expect(cleanMeal({ date: "nope", items: [egg] })).toBeNull();
    expect(cleanMeal({ date: "2026-12-05", items: [] })).toBeNull();
    const m = cleanMeal({ date: "2026-12-05", slot: "breakfast", items: [egg, egg], source: "say" })!;
    expect(m.confidence).toBe(0.95);
    expect(intakeByDay([m, { ...m, date: "2026-12-06" }]).get("2026-12-05")).toBe(144);
  });

  it("puts your most-logged foods first", () => {
    const f = (id: number, uses: number): Food => ({ id, name: `f${id}`, serving: null, kcal: 1, proteinG: 0, carbsG: 0, fatG: 0, fiberG: 0, micros: {}, uses });
    expect(topFoods([f(1, 2), f(2, 9), f(3, 9), f(4, 0)], 3).map((x) => x.id)).toEqual([3, 2, 1]);
  });
});

describe("goal-1 nutrients", () => {
  it("leans toward iron in the period and folate and choline after ovulation, with no alcohol in the wait", () => {
    expect(nutrientRefs("deficit", "menstrual")[0].key).toBe("ironMg");
    const wait = nutrientRefs("maintenance", "tww_mid", ["No alcohol"]);
    expect(wait.slice(0, 3).map((r) => r.key)).toEqual(["folateMcg", "cholineMg", "alcoholG"]);
    expect(wait.find((r) => r.key === "alcoholG")!.amount).toBe(0);
    expect(nutrientRefs("deficit", "follicular", ["No alcohol"]).find((r) => r.key === "alcoholG")!.amount).toBe(14);
  });

  it("uses pregnancy amounts in pregnancy", () => {
    const p = nutrientRefs("pregnancy", "unknown");
    expect(p.find((r) => r.key === "folateMcg")!.amount).toBe(600);
    expect(p.find((r) => r.key === "ironMg")!.amount).toBe(27);
  });
});

describe("nourish", () => {
  const item = (x: Partial<MealItem>): MealItem => ({
    name: "x", amount: "1", kcal: 0, proteinG: 0, carbsG: 0, fatG: 0, fiberG: 0, micros: {}, confidence: 1, ...x,
  } as MealItem);
  it("points at the lowest nutrient and caps at full", () => {
    const n = nourish([item({ proteinG: 80, micros: { folateMcg: 600, ironMg: 27, omega3Mg: 300, cholineMg: 55 } })]);
    expect(n.watch?.short).toBe("Choline");
    expect(n.rows.find((r) => r.short === "Protein")!.pct).toBe(1);
  });
  it("nothing logged: everything empty, nothing to watch but the first", () => {
    const n = nourish([]);
    expect(n.any).toBe(false);
    expect(n.rows.every((r) => r.pct === 0)).toBe(true);
  });
});
