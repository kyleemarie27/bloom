import { addDays } from "./dates.js";
import { dayItems, totals, type Meal, type MealItem } from "./food.js";

/**
 * Caffeine for the day: the limit, the meter and its words. Pure, shared by the app and the API.
 *
 * The limit is 200 mg a day, the common pregnancy guidance (ACOG), and Bloom uses it whatever the mode.
 * Code owns this number; a prompt may explain it but never sets it. Wording stays plain: no red, no
 * "over budget", and nothing that reads as a scolding.
 */
export const CAFFEINE_LIMIT_MG = 200;

export interface CaffeineDay {
  mg: number;
  limit: number;
  /** mg left before the limit, never below 0. */
  left: number;
  /** 0..1+ of the limit (can pass 1). */
  frac: number;
  past: boolean;
  /** How many logged items carried a caffeine number today. */
  drinks: number;
  line: string;
}

export function caffeineDay(items: MealItem[], limit = CAFFEINE_LIMIT_MG): CaffeineDay {
  const mg = Math.round(totals(items).micros.caffeineMg);
  const drinks = items.filter((i) => (i.micros.caffeineMg ?? 0) > 0).length;
  const left = Math.max(0, limit - mg);
  const past = mg > limit;
  return { mg, limit, left, frac: mg / limit, past, drinks, line: caffeineLine(mg, limit) };
}

/** One plain sentence under the meter. */
export function caffeineLine(mg: number, limit = CAFFEINE_LIMIT_MG): string {
  if (mg <= 0) return "No caffeine logged today.";
  if (mg > limit) return `${mg - limit} mg past ${limit} today. Decaf, herbal tea or water from here.`;
  if (mg === limit) return `Right at ${limit} mg. Decaf, herbal tea or water from here.`;
  const left = limit - mg;
  if (left < 30) return `About ${left} mg left today: enough for decaf, not much more.`;
  if (left < 70) return `About ${left} mg left today: roughly a cup of tea.`;
  return `About ${left} mg left today.`;
}

/** The last `n` days of caffeine, oldest first, for the week strip. */
export function caffeineWeek(meals: Meal[], today: string, n = 7): { date: string; mg: number }[] {
  return Array.from({ length: n }, (_, i) => {
    const date = addDays(today, i - n + 1);
    return { date, mg: Math.round(totals(dayItems(meals, date)).micros.caffeineMg) };
  });
}

/**
 * Common drinks for the one-tap picker. Caffeine and calories are typical values: cafe drinks vary a
 * lot (a chain's 16 oz drip can be 300 mg or more), so the picker lets her edit the number before saving.
 */
export interface Drink { key: string; name: string; amount: string; caffeineMg: number; kcal: number; proteinG: number; carbsG: number; fatG: number }
export const DRINKS: Drink[] = [
  { key: "drip12", name: "Café drip coffee", amount: "12 oz", caffeineMg: 235, kcal: 5, proteinG: 0.5, carbsG: 0, fatG: 0 },
  { key: "drip16", name: "Café drip coffee", amount: "16 oz", caffeineMg: 310, kcal: 5, proteinG: 0.5, carbsG: 0, fatG: 0 },
  { key: "home8", name: "Home-brewed coffee", amount: "8 oz cup", caffeineMg: 95, kcal: 2, proteinG: 0.3, carbsG: 0, fatG: 0 },
  { key: "cold16", name: "Cold brew", amount: "16 oz", caffeineMg: 205, kcal: 5, proteinG: 0.5, carbsG: 0, fatG: 0 },
  { key: "espresso", name: "Espresso", amount: "1 shot", caffeineMg: 75, kcal: 3, proteinG: 0.1, carbsG: 0.5, fatG: 0 },
  { key: "latte1", name: "Latte or cappuccino", amount: "12 oz, 1 shot", caffeineMg: 75, kcal: 150, proteinG: 10, carbsG: 15, fatG: 6 },
  { key: "latte2", name: "Latte or cappuccino", amount: "16 oz, 2 shots", caffeineMg: 150, kcal: 190, proteinG: 13, carbsG: 19, fatG: 7 },
  { key: "americano", name: "Americano", amount: "16 oz, 3 shots", caffeineMg: 225, kcal: 15, proteinG: 1, carbsG: 2, fatG: 0 },
  { key: "matcha", name: "Matcha latte", amount: "16 oz", caffeineMg: 80, kcal: 240, proteinG: 12, carbsG: 34, fatG: 7 },
  { key: "chai", name: "Chai latte", amount: "16 oz", caffeineMg: 95, kcal: 240, proteinG: 8, carbsG: 45, fatG: 4.5 },
  { key: "black", name: "Black tea", amount: "8 oz", caffeineMg: 47, kcal: 2, proteinG: 0, carbsG: 0.5, fatG: 0 },
  { key: "green", name: "Green tea", amount: "8 oz", caffeineMg: 28, kcal: 2, proteinG: 0, carbsG: 0, fatG: 0 },
  { key: "decaf", name: "Decaf coffee", amount: "12 oz", caffeineMg: 10, kcal: 5, proteinG: 0.5, carbsG: 0, fatG: 0 },
  { key: "cola", name: "Diet cola", amount: "12 oz can", caffeineMg: 46, kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 },
  { key: "choc", name: "Dark chocolate", amount: "1 oz", caffeineMg: 23, kcal: 170, proteinG: 2, carbsG: 13, fatG: 12 },
];

export function drinkItem(d: Drink, caffeineMg = d.caffeineMg): MealItem {
  return {
    name: d.name, amount: d.amount, kcal: d.kcal, proteinG: d.proteinG, carbsG: d.carbsG, fatG: d.fatG, fiberG: 0,
    micros: { caffeineMg: Math.max(0, Math.min(1000, Math.round(caffeineMg))), alcoholG: 0 },
    confidence: null, question: null, foodId: null,
  };
}
