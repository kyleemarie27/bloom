import type Anthropic from "@anthropic-ai/sdk";
import { q } from "./db.js";

/**
 * Ask's look-ups: read-only queries over everything she has logged, so Ask isn't limited to the
 * snapshot the browser sends. Main account only: api/ask.ts offers these tools only when the session's
 * role is "me" (never from a flag the browser sets), and the partner's Ask never gets them.
 * Every query is parameterized and date-bounded; nothing here writes.
 */

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 62;

type Input = Record<string, unknown>;

export const ASK_TOOLS: Anthropic.Beta.BetaTool[] = [
  {
    name: "get_days",
    description:
      "Everything logged on each day in a date range (at most 62 days per call): cycle check-in (flow, mucus, mood, symptoms, notes, tests), LH strips, Oura (sleep score, HRV, resting HR, breathing rate overnight in breaths per minute, temperature vs baseline in °F, steps, active kcal, move goal, stress and recovery minutes, resilience, cardiovascular age, VO2 max), every meal with its items and totals, labels (alcohol, meditation, stress...), workouts, weigh-ins, the day's targets and energy out, evidence notes and her journal answer. Use it for any question about specific dates, or for detail older than the snapshot's last 14 days.",
    eager_input_streaming: true,
    input_schema: {
      type: "object",
      properties: {
        from: { type: "string", description: "First day, YYYY-MM-DD" },
        to: { type: "string", description: "Last day, YYYY-MM-DD (inclusive)" },
      },
      required: ["from", "to"],
    },
  },
  {
    name: "get_summary",
    description:
      "Week-by-week or month-by-month averages over any range (up to 3 years): food (energy, protein, fiber, days logged), Oura (sleep, HRV, resting HR, overnight breathing rate, steps, active kcal), weight (first and last), workouts by type, labels by count, and periods started. Use it for trends and comparisons across months.",
    eager_input_streaming: true,
    input_schema: {
      type: "object",
      properties: {
        from: { type: "string", description: "YYYY-MM-DD" },
        to: { type: "string", description: "YYYY-MM-DD" },
        by: { type: "string", enum: ["week", "month"] },
      },
      required: ["from", "to", "by"],
    },
  },
  {
    name: "search_meals",
    description: "Find meals by food name (e.g. 'salmon', 'wine', 'oatmeal') across all her history, newest first, up to 60.",
    eager_input_streaming: true,
    input_schema: {
      type: "object",
      properties: { text: { type: "string", description: "Words to look for in item names" } },
      required: ["text"],
    },
  },
  {
    name: "get_labs",
    description: "All her lab results with reference ranges, newest first. Optionally filter by test or panel name (e.g. 'TSH', 'AMH', 'iron').",
    eager_input_streaming: true,
    input_schema: { type: "object", properties: { test: { type: "string" } } },
  },
  {
    name: "get_body_scans",
    description: "Every DEXA scan: body fat %, total, fat and lean lb, bone, visceral fat and regions.",
    eager_input_streaming: true,
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "get_predictions",
    description: "The cycle predictions Bloom posted in a date range (ovulation status and date, fertile window, next period, reasoning), newest first, up to 20.",
    eager_input_streaming: true,
    input_schema: {
      type: "object",
      properties: { from: { type: "string" }, to: { type: "string" } },
      required: ["from", "to"],
    },
  },
];

/** Thrown for bad input: returned to the model as an error tool_result, never crashes the answer. */
export class ToolInputError extends Error {}

function day(x: unknown, name: string): string {
  if (typeof x !== "string" || !DATE.test(x) || Number.isNaN(Date.parse(x))) throw new ToolInputError(`${name} must be a date like 2026-12-01`);
  return x;
}

function range(input: Input, maxDays: number): [string, string] {
  let a = day(input.from, "from");
  let b = day(input.to, "to");
  if (a > b) [a, b] = [b, a];
  const span = (Date.parse(b) - Date.parse(a)) / 86_400_000 + 1;
  if (span > maxDays) throw new ToolInputError(`At most ${maxDays} days per call; split the range.`);
  return [a, b];
}

const r1 = (n: unknown) => (n == null ? null : Math.round(Number(n) * 10) / 10);

async function getDays(input: Input) {
  const [a, b] = range(input, MAX_DAYS);
  const args = [a, b];
  const d = (col = "date") => `${col}::text AS date`;
  const between = (col = "date") => `${col} BETWEEN $1 AND $2`;
  const [logs, lh, oura, meals, tags, workouts, weights, targets, evidence, journal] = await Promise.all([
    q(`SELECT ${d()}, flow, intercourse, symptoms, mood, cervical_mucus, bbt, pregnancy_test, ovulation, preg, notes FROM day_logs WHERE ${between()} ORDER BY date`, args),
    q(`SELECT ${d()}, taken_at, ratio, level FROM lh_tests WHERE ${between()} ORDER BY date, taken_at`, args),
    q(`SELECT ${d()}, sleep_score, hrv, rhr, resp_rate, temp_dev, steps, active_kcal, active_target_kcal, stress_high_min, recovery_high_min, stress_summary, resilience, vascular_age, vo2_max FROM wearable_days WHERE ${between()} ORDER BY date`, args),
    q(`SELECT ${d()}, slot, items, kcal, protein_g FROM meals WHERE ${between()} ORDER BY date, created_at`, args),
    q(`SELECT ${d()}, name, amount, at FROM tags WHERE ${between()} ORDER BY date, at NULLS LAST`, args),
    q(`SELECT ${d()}, type, minutes, kcal, label, start_at FROM workouts WHERE ${between()} ORDER BY date, start_at NULLS LAST`, args),
    q(`SELECT ${d()}, lb, taken_at FROM weights WHERE ${between()} ORDER BY date, taken_at NULLS FIRST`, args),
    q(`SELECT ${d()}, kcal, protein_g, burn_estimate, mode, reason, inputs FROM targets WHERE ${between()} ORDER BY date`, args),
    q(`SELECT ${d()}, kind, text FROM evidence WHERE ${between()} ORDER BY date, id`, args),
    q(`SELECT ${d()}, prompt, answer FROM journal WHERE author='me' AND ${between()} ORDER BY date`, args),
  ]);
  const days = new Map<string, Record<string, unknown>>();
  const at = (date: string) => {
    if (!days.has(date)) days.set(date, { date });
    return days.get(date)!;
  };
  const push = (date: string, key: string, v: unknown) => {
    const o = at(date);
    ((o[key] as unknown[]) ??= []).push(v);
  };
  for (const x of logs.rows) {
    const { date, ...rest } = x;
    const clean = Object.fromEntries(Object.entries(rest).filter(([, v]) => v != null && !(Array.isArray(v) && !v.length)));
    if (Object.keys(clean).length) at(date).checkIn = clean;
  }
  for (const x of lh.rows) push(x.date, "lh", { time: x.taken_at ?? undefined, ratio: r1(x.ratio), level: x.level });
  for (const x of oura.rows) {
    at(x.date).oura = {
      sleepScore: x.sleep_score, hrvMs: r1(x.hrv), restingHr: x.rhr, breathsPerMin: r1(x.resp_rate),
      tempVsBaselineF: x.temp_dev == null ? null : Math.round(Number(x.temp_dev) * 1.8 * 100) / 100,
      steps: x.steps, activeKcal: x.active_kcal, moveGoalKcal: x.active_target_kcal,
      stressHighMin: x.stress_high_min ?? undefined, recoveryHighMin: x.recovery_high_min ?? undefined, stressDay: x.stress_summary ?? undefined,
      resilience: x.resilience ?? undefined, cardiovascularAge: x.vascular_age ?? undefined, vo2Max: x.vo2_max == null ? undefined : Number(x.vo2_max),
    };
  }
  for (const x of meals.rows) {
    const items = (Array.isArray(x.items) ? x.items : []).map((i: any) => ({
      name: i?.name, amount: i?.amount ?? undefined, kcal: Math.round(Number(i?.kcal) || 0),
      proteinG: r1(i?.proteinG), carbsG: r1(i?.carbsG), fatG: r1(i?.fatG), fiberG: r1(i?.fiberG),
    }));
    push(x.date, "meals", { slot: x.slot, kcal: x.kcal, proteinG: r1(x.protein_g), items });
  }
  for (const o of days.values()) {
    const ms = o.meals as { kcal: number; items: { proteinG: number | null; fiberG: number | null }[] }[] | undefined;
    if (!ms) continue;
    const all = ms.flatMap((m) => m.items);
    o.foodTotals = {
      kcal: ms.reduce((s, m) => s + (m.kcal || 0), 0),
      proteinG: Math.round(all.reduce((s, i) => s + (i.proteinG ?? 0), 0)),
      fiberG: Math.round(all.reduce((s, i) => s + (i.fiberG ?? 0), 0)),
      slots: [...new Set((o.meals as { slot: string }[]).map((m) => m.slot))],
    };
  }
  for (const x of tags.rows) push(x.date, "labels", x.amount == null ? x.name : `${x.name} ${r1(x.amount)}`);
  for (const x of workouts.rows) push(x.date, "workouts", { type: x.type, minutes: x.minutes, kcal: x.kcal, label: x.label ?? undefined });
  for (const x of weights.rows) push(x.date, "weightLb", r1(x.lb));
  for (const x of targets.rows) {
    const parts = x.inputs?.parts;
    at(x.date).targets = {
      kcal: x.kcal, proteinG: x.protein_g, mode: x.mode, reason: x.reason ?? undefined,
      energyOutKcal: parts ? Math.round(parts.burnKcal + (parts.todayAdjustKcal ?? 0)) : x.burn_estimate,
    };
  }
  for (const x of evidence.rows) push(x.date, "notes", `${x.kind}: ${x.text}`);
  for (const x of journal.rows) at(x.date).journal = { prompt: x.prompt, answer: x.answer };
  return { from: a, to: b, days: [...days.values()].sort((x, y) => String(x.date).localeCompare(String(y.date))) };
}

async function getSummary(input: Input) {
  const [a, b] = range(input, 3 * 366);
  const unit = input.by === "month" ? "month" : "week";
  const args = [a, b, unit];
  const bucket = `date_trunc($3, date)::date::text`;
  const [food, oura, weight, wk, tg, periods] = await Promise.all([
    q(`WITH d AS (SELECT date, sum(kcal) kcal, sum(protein_g) p,
         sum((SELECT coalesce(sum((i->>'fiberG')::numeric),0) FROM jsonb_array_elements(items) i)) f
       FROM meals WHERE date BETWEEN $1 AND $2 GROUP BY date)
       SELECT ${bucket} AS period, count(*)::int days_logged, round(avg(kcal)) kcal, round(avg(p)) protein_g, round(avg(f)) fiber_g FROM d GROUP BY 1`, args),
    q(`SELECT ${bucket} AS period, round(avg(sleep_score)) sleep_score, round(avg(hrv),1) hrv, round(avg(rhr),1) rhr, round(avg(resp_rate),1) breaths_per_min,
         round(avg(steps)) steps, round(avg(active_kcal)) active_kcal FROM wearable_days WHERE date BETWEEN $1 AND $2 GROUP BY 1`, args),
    q(`SELECT DISTINCT ON (period) period, first_lb, last_lb FROM (
         SELECT ${bucket} AS period, first_value(lb) OVER w first_lb, last_value(lb) OVER w last_lb
         FROM weights WHERE date BETWEEN $1 AND $2
         WINDOW w AS (PARTITION BY date_trunc($3, date) ORDER BY date, taken_at NULLS FIRST ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING)) x`, args),
    q(`SELECT ${bucket} AS period, type, count(*)::int n, coalesce(sum(minutes),0)::int minutes FROM workouts WHERE date BETWEEN $1 AND $2 GROUP BY 1, 2`, args),
    q(`SELECT ${bucket} AS period, name, count(DISTINCT date)::int days FROM tags WHERE date BETWEEN $1 AND $2 GROUP BY 1, 2`, args),
    q(`SELECT ${bucket} AS period, array_agg(date::text ORDER BY date) starts FROM day_logs l
       WHERE date BETWEEN $1 AND $2 AND flow IN ('light','medium','heavy')
         AND NOT EXISTS (SELECT 1 FROM day_logs p WHERE p.date BETWEEN l.date - 3 AND l.date - 1 AND p.flow IN ('light','medium','heavy'))
       GROUP BY 1`, args),
  ]);
  const out = new Map<string, Record<string, unknown>>();
  const at = (p: string) => {
    if (!out.has(p)) out.set(p, { [unit + "Of"]: p });
    return out.get(p)!;
  };
  const num = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v == null ? null : Number(v)]));
  for (const { period, ...x } of food.rows) at(period).food = num(x);
  for (const { period, ...x } of oura.rows) at(period).oura = num(x);
  for (const { period, ...x } of weight.rows) at(period).weightLb = num(x);
  for (const x of wk.rows) (((at(x.period).workouts as Record<string, unknown>) ??= {})[x.type] = { count: x.n, minutes: x.minutes });
  for (const x of tg.rows) (((at(x.period).labelDays as Record<string, number>) ??= {})[x.name] = x.days);
  for (const x of periods.rows) at(x.period).periodStarted = x.starts;
  return { from: a, to: b, by: unit, periods: [...out.values()].sort((x, y) => String(x[unit + "Of"]).localeCompare(String(y[unit + "Of"]))) };
}

async function searchMeals(input: Input) {
  const text = typeof input.text === "string" ? input.text.trim().slice(0, 60) : "";
  if (!text) throw new ToolInputError("text is required");
  const like = `%${text.replace(/[\\%_]/g, (c) => "\\" + c)}%`;
  const { rows } = await q(
    `SELECT date::text AS date, slot, items, kcal FROM meals
     WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(items) i WHERE i->>'name' ILIKE $1)
     ORDER BY date DESC, created_at DESC LIMIT 60`,
    [like],
  );
  return {
    text,
    meals: rows.map((x) => ({
      date: x.date, slot: x.slot, kcal: x.kcal,
      items: (Array.isArray(x.items) ? x.items : []).map((i: any) => `${i?.name}${i?.amount ? ` (${i.amount})` : ""}, ${Math.round(Number(i?.kcal) || 0)} kcal`),
    })),
  };
}

async function getLabs(input: Input) {
  const t = typeof input.test === "string" ? input.test.trim().slice(0, 60) : "";
  const like = `%${t.replace(/[\\%_]/g, (c) => "\\" + c)}%`;
  const { rows } = await q(
    `SELECT date::text AS date, panel, test, value_num, value_text, unit, ref_low, ref_high, flag, status FROM lab_results
     ${t ? "WHERE test ILIKE $1 OR panel ILIKE $1" : ""} ORDER BY date DESC, test LIMIT 300`,
    t ? [like] : [],
  );
  return {
    labs: rows.map((x) => ({
      date: x.date, panel: x.panel ?? undefined, test: x.test,
      value: x.value_num != null ? Number(x.value_num) : x.value_text, unit: x.unit ?? undefined,
      range: x.ref_low != null || x.ref_high != null ? [x.ref_low == null ? null : Number(x.ref_low), x.ref_high == null ? null : Number(x.ref_high)] : undefined,
      flag: x.flag ?? undefined, status: x.status,
    })),
  };
}

async function getBodyScans() {
  const { rows } = await q(
    `SELECT date::text AS date, provider, body_fat_pct, total_lb, fat_lb, lean_lb, bmc_lb, visceral_fat, bmd, bone_density_t, bone_density_z, regions
     FROM body_scans ORDER BY date`,
  );
  return { scans: rows.map((x) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, typeof v === "string" && k !== "date" && k !== "provider" ? Number(v) : v]))) };
}

async function getPredictions(input: Input) {
  const [a, b] = range(input, 3 * 366);
  const { rows } = await q(
    `SELECT date::text AS date, content, created_at FROM predictions WHERE date BETWEEN $1 AND $2 ORDER BY created_at DESC LIMIT 20`,
    [a, b],
  );
  return { predictions: rows.map((x) => ({ postedOn: x.date, ...x.content })) };
}

/** Runs one tool and returns its result as text for a tool_result block. Throws ToolInputError for bad input. */
export async function runAskTool(name: string, input: unknown): Promise<string> {
  const i: Input = input && typeof input === "object" && !Array.isArray(input) ? (input as Input) : {};
  const out =
    name === "get_days" ? await getDays(i)
    : name === "get_summary" ? await getSummary(i)
    : name === "search_meals" ? await searchMeals(i)
    : name === "get_labs" ? await getLabs(i)
    : name === "get_body_scans" ? await getBodyScans()
    : name === "get_predictions" ? await getPredictions(i)
    : null;
  if (!out) throw new ToolInputError(`No tool called ${name}`);
  const text = JSON.stringify(out);
  // Keep one result to a sane size; a month of full days is well under this.
  if (text.length > 150_000) throw new ToolInputError("That's too much at once; ask for a shorter range.");
  return text;
}
