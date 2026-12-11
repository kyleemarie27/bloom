import type { VercelRequest } from "@vercel/node";
import { cleanMeal, cleanMealItem, foodKey, MEAL_SLOTS, totals, type Combo, type Food, type Meal, type MealItem } from "../../shared/food.js";
import { method } from "./auth.js";
import { HttpError, q } from "./db.js";
import { loadMeals, recomputeQuietly, requestToday } from "./targets.js";

/**
 * Food (docs/PRD.md → M3). Main account only: bodyRoute checks the role before it gets here.
 *   meals    GET, POST {meal, combo?: name}, DELETE ?id
 *   foods    GET (your library, most-used first)
 *   combos   GET, POST {name, slot, items, replace?}, POST ?log=<id> {date, slot?} (one tap logs it), DELETE ?id
 * A meal only arrives here after she tapped save on the review screen; the AI read is
 * /api/import-extract with source "meal", which saves nothing.
 */
export const FOOD_COLS = `id, name, serving, kcal, protein_g AS "proteinG", carbs_g AS "carbsG", fat_g AS "fatG", fiber_g AS "fiberG", micros, uses, source`;

export async function loadFoods(limit = 60): Promise<Food[]> {
  return (await q<Food>(`SELECT ${FOOD_COLS} FROM foods ORDER BY uses DESC, last_used DESC LIMIT $1`, [limit])).rows;
}
export async function loadCombos(): Promise<Combo[]> {
  return (await q<Combo>(`SELECT id, name, slot, items, uses FROM combos ORDER BY uses DESC, id`)).rows;
}

/** Each logged item joins the library (or counts as another use of the food it matches). */
async function learnFoods(items: MealItem[]) {
  for (const i of items) {
    const key = foodKey(i.name);
    if (!key) continue;
    if (i.foodId) {
      await q(`UPDATE foods SET uses = uses + 1, last_used = now() WHERE id=$1`, [i.foodId]);
      continue;
    }
    await q(
      `INSERT INTO foods (name, name_key, serving, kcal, protein_g, carbs_g, fat_g, fiber_g, micros, source, uses)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'log',1)
       ON CONFLICT (name_key) DO UPDATE SET uses = foods.uses + 1, last_used = now()`,
      [i.name, key, i.amount, i.kcal, i.proteinG, i.carbsG, i.fatG, i.fiberG, JSON.stringify(i.micros)],
    );
  }
}

export async function saveMeal(meal: Meal, batchId: number | null = null): Promise<Meal> {
  const t = totals(meal.items);
  const { rows } = await q<Meal>(
    `INSERT INTO meals (date, slot, items, kcal, protein_g, transcript, confidence, source, batch_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id, date::text AS date, slot, items, source, transcript, confidence, created_at AS "createdAt"`,
    [meal.date, meal.slot, JSON.stringify(meal.items), t.kcal, t.proteinG, meal.transcript ?? null, meal.confidence ?? null, meal.source, batchId],
  );
  await learnFoods(meal.items);
  return rows[0];
}

const idOf = (req: VercelRequest) => {
  const id = Number(req.query.id);
  if (!Number.isInteger(id)) throw new HttpError(400, "Missing id.");
  return id;
};

export async function foodRoute(req: VercelRequest, kind: string) {
  if (kind === "meals") {
    const m = method(req, "GET", "POST", "DELETE");
    if (m === "DELETE") {
      await q("DELETE FROM meals WHERE id=$1", [idOf(req)]);
      await recomputeQuietly(requestToday(req));
      return { ok: true };
    }
    if (m === "POST") {
      const meal = cleanMeal(req.body?.meal);
      if (!meal) throw new HttpError(400, "A meal needs a date and at least one item.");
      const saved = await saveMeal(meal);
      const comboName = typeof req.body?.combo === "string" ? req.body.combo.trim().slice(0, 60) : "";
      if (comboName) await q(`INSERT INTO combos (name, slot, items, uses) VALUES ($1,$2,$3,1)`, [comboName, meal.slot, JSON.stringify(meal.items)]);
      await recomputeQuietly(requestToday(req));
      return { meal: saved };
    }
    return { meals: await loadMeals() };
  }
  if (kind === "foods") {
    method(req, "GET");
    return { foods: await loadFoods() };
  }
  if (kind === "combos") {
    const m = method(req, "GET", "POST", "DELETE");
    if (m === "DELETE") {
      await q("DELETE FROM combos WHERE id=$1", [idOf(req)]);
      return { ok: true };
    }
    if (m === "POST" && req.query.log) {
      // One tap: the saved combo becomes today's meal, with no review (she made it herself).
      const { rows } = await q<Combo>(`SELECT id, name, slot, items, uses FROM combos WHERE id=$1`, [Number(req.query.log)]);
      if (!rows[0]) throw new HttpError(404, "That combo is gone.");
      const meal = cleanMeal({ date: req.body?.date, slot: MEAL_SLOTS.includes(req.body?.slot) ? req.body.slot : rows[0].slot, items: rows[0].items, source: "tap" });
      if (!meal) throw new HttpError(400, "Pick a date.");
      const saved = await saveMeal(meal);
      await q(`UPDATE combos SET uses = uses + 1 WHERE id=$1`, [rows[0].id]);
      await recomputeQuietly(requestToday(req));
      return { meal: saved };
    }
    if (m === "POST") {
      const name = typeof req.body?.name === "string" ? req.body.name.trim().slice(0, 60) : "";
      const items = (Array.isArray(req.body?.items) ? req.body.items : []).map(cleanMealItem).filter(Boolean);
      if (!name || !items.length) throw new HttpError(400, "A combo needs a name and at least one item.");
      const slot = MEAL_SLOTS.includes(req.body?.slot) ? req.body.slot : null;
      // replace: one combo per name (the prenatal routine is saved this way).
      if (req.body?.replace === true) await q("DELETE FROM combos WHERE name=$1", [name]);
      const { rows } = await q<Combo>(`INSERT INTO combos (name, slot, items) VALUES ($1,$2,$3) RETURNING id, name, slot, items, uses`, [name, slot, JSON.stringify(items)]);
      return { combo: rows[0] };
    }
    return { combos: await loadCombos() };
  }
  throw new HttpError(404, "Not found.");
}
