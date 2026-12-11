import { describe, expect, it } from "vitest";
import { cleanMeal, cleanMealItem, foodKey, intakeByDay, nourish, nutrientRefs, PRENATAL_COMBO, PRENATAL_COMBO_PM, prenatalChange, prenatalParts, scaleItem, topFoods, totals, type Food, type MealItem } from "../shared/food";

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

describe("prenatal tap", () => {
  const pill = { name: "Prenatal", amount: "1 softgel", kcal: 10, proteinG: 0, carbsG: 0, fatG: 1, fiberG: 0, micros: { folateMcg: 1000, cholineMg: 55, ironMg: 27, omega3Mg: 200 }, confidence: 1 } as MealItem;
  const routine = { id: 7, name: PRENATAL_COMBO, slot: null, items: [pill], uses: 0 };
  it("tap adds the routine as one prenatal entry, once", () => {
    const r = prenatalChange([], "2026-12-11", true, routine);
    expect(r.add).toMatchObject({ date: "2026-12-11", source: "prenatal", items: [pill] });
    const again = prenatalChange([{ id: 3, ...r.add! }], "2026-12-11", true, routine);
    expect(again.add).toBeNull();
  });
  it("un-tap removes that day's prenatal entry and nothing else", () => {
    const meals = [
      { id: 3, date: "2026-12-11", slot: "breakfast" as const, items: [pill], source: "prenatal" },
      { id: 4, date: "2026-12-11", slot: "breakfast" as const, items: [pill], source: "say" },
      { id: 5, date: "2026-12-10", slot: "breakfast" as const, items: [pill], source: "prenatal" },
    ];
    expect(prenatalChange(meals, "2026-12-11", false, routine)).toEqual({ add: null, remove: [3] });
  });
  it("no routine yet: the tap logs no food", () => {
    expect(prenatalChange([], "2026-12-11", true, null)).toEqual({ add: null, remove: [] });
  });
  it("the prenatal entry fills Nourish", () => {
    const n = nourish([pill]);
    expect(n.rows.find((r) => r.short === "Folate")!.pct).toBe(1);
    expect(n.watch?.short).toBe("Protein");
  });
});

describe("split prenatal routine", () => {
  const pill = (name: string, omega3Mg = 0) => ({ name, amount: "1", kcal: 0, proteinG: 0, carbsG: 0, fatG: 0, fiberG: 0, micros: { omega3Mg }, confidence: 1 } as MealItem);
  const am = { id: 1, name: PRENATAL_COMBO, slot: null, items: [pill("Prenatal")], uses: 0 };
  const pm = { id: 2, name: PRENATAL_COMBO_PM, slot: null, items: [pill("DHA", 300)], uses: 0 };
  it("knows when it's split", () => {
    expect(prenatalParts([am, pm]).split).toBe(true);
    expect(prenatalParts([am]).split).toBe(false);
  });
  it("morning logs at breakfast, evening at dinner, and each un-tap removes only its own", () => {
    const a = prenatalChange([], "2026-12-11", true, am, "lunch", "am").add!;
    const b = prenatalChange([], "2026-12-11", true, pm, "lunch", "pm").add!;
    expect([a.slot, b.slot]).toEqual(["breakfast", "dinner"]);
    const meals = [{ ...a, id: 10 }, { ...b, id: 11 }];
    expect(prenatalChange(meals, "2026-12-11", false, pm, "lunch", "pm").remove).toEqual([11]);
    expect(prenatalChange(meals, "2026-12-11", false, am, "lunch", "am").remove).toEqual([10]);
    // Tapping the evening part again doesn't add a second one.
    expect(prenatalChange(meals, "2026-12-11", true, pm, "lunch", "pm").add).toBeNull();
  });
});
