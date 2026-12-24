import type { VercelRequest } from "@vercel/node";
import { fatFreeLb, weightSummary, workingWeight } from "../../shared/body.js";
import { buildModel, phaseFor } from "../../shared/cycle.js";
import { addDays, isISODate } from "../../shared/dates.js";
import { intakeByDay, type Meal } from "../../shared/food.js";
import { goalState, type GoalState } from "../../shared/goals.js";
import { activePregnancy, gestation } from "../../shared/pregnancy.js";
import { gainStatus } from "../../shared/pregnancyGain.js";
import {
  averageActivity, clampProposal, computeTargets, explainChange, learnBurn, TARGET_RULES, type Proposal, type TargetRow, type Targets,
} from "../../shared/targets.js";
import { workoutKcal } from "../../shared/workouts.js";
import { loadScans, loadWeights, loadWorkouts } from "./body.js";
import { askJson, fakeAi } from "./claude.js";
import { HttpError, q } from "./db.js";
import { loadGoals } from "./goals.js";
import { latestPrediction, loadCycleData } from "./predict.js";

/**
 * Targets that update themselves (docs/PRD.md → M8). The math is shared/targets.ts; this file loads
 * the inputs, saves one row per day with the reason it moved, and runs the weekly AI review.
 *
 * recomputeTargets() runs right after anything that can move the number: a weigh-in, a DEXA, a
 * workout (logged, Oura or Apple Health), a meal, a goal change, the nightly Oura sync, and whenever
 * Today asks for the targets. It's cheap and idempotent: an unchanged target keeps its old reason.
 */

/** The phone's own date, sent by the app on every request (the server runs on UTC). */
export function requestToday(req: VercelRequest): string {
  const h = req.headers["x-bloom-today"];
  const v = Array.isArray(h) ? h[0] : h;
  const utc = new Date().toISOString().slice(0, 10);
  if (isISODate(v) && Math.abs(Date.parse(v!) - Date.parse(utc)) <= 86_400_000) return v!;
  return utc;
}

/** The app's UTC offset, remembered so the nightly job (which has no phone) knows her date. */
export async function rememberOffset(req: VercelRequest) {
  const v = Number(req.headers["x-bloom-offset"]);
  if (Number.isInteger(v) && Math.abs(v) <= 14 * 60) {
    await q("INSERT INTO settings (key, value) VALUES ('client_offset', $1) ON CONFLICT (key) DO UPDATE SET value=$1", [JSON.stringify({ minutes: v })]);
  }
}
async function localNow(): Promise<Date> {
  const { rows } = await q<{ value: { minutes: number } }>("SELECT value FROM settings WHERE key='client_offset'");
  const offset = rows[0]?.value?.minutes ?? 0;
  return new Date(Date.now() + offset * 60_000);
}
export async function localTodayForCron(): Promise<string> {
  return (await localNow()).toISOString().slice(0, 10);
}
/** Her local time of day in hours, for today's live activity; null for a past day. */
async function localHourOn(today: string): Promise<number | null> {
  const now = await localNow();
  if (now.toISOString().slice(0, 10) !== today) return null;
  return now.getUTCHours() + now.getUTCMinutes() / 60;
}

export const TARGET_COLS = `date::text AS date, kcal, protein_g AS "proteinG", carbs_g AS "carbsG", fat_g AS "fatG",
  burn_estimate AS "burnEstimate", mode, reason, inputs, changed_at AS "changedAt"`;

export async function loadMeals(days = 400): Promise<Meal[]> {
  const { rows } = await q<Meal>(
    `SELECT id, date::text AS date, slot, items, source, transcript, confidence, created_at AS "createdAt"
     FROM meals WHERE date > now() - ($1 || ' days')::interval ORDER BY date, created_at, id`,
    [String(days)],
  );
  return rows;
}

interface AiState { adjustKcal: number; proteinG: number | null; acceptedAt: string | null }
interface Review { madeAt: string; date: string; proposal: Proposal; clamped: string[]; status: "pending" | "applied" | "accepted" | "dismissed"; mode: string; dexaDate: string | null }

async function getSetting<T>(key: string): Promise<T | null> {
  const { rows } = await q<{ value: T }>("SELECT value FROM settings WHERE key=$1", [key]);
  return rows[0]?.value ?? null;
}
async function putSetting(key: string, value: unknown) {
  await q("INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value=$2", [key, JSON.stringify(value)]);
}

/** Everything computeTargets needs, read fresh from the database. */
async function inputsFor(today: string) {
  const [goals, data, prediction, weights, scans, workouts, meals, wear, ai, recent, localHour] = await Promise.all([
    loadGoals(), loadCycleData(), latestPrediction(), loadWeights(), loadScans(), loadWorkouts(), loadMeals(40),
    q<{ date: string; activeKcal: number | null; through: number | null }>(`SELECT date::text AS date, active_kcal AS "activeKcal", active_through_hour AS through FROM wearable_days WHERE date > now() - interval '30 days'`),
    getSetting<AiState>("targets_ai"),
    q<{ burn: number }>(`SELECT burn_estimate AS burn FROM targets WHERE date >= $1 AND date < $2`, [addDays(today, -7), today]),
    localHourOn(today),
  ]);
  const model = buildModel(data.logs, data.lh, data.settings, data.wearable);
  const weight = weightSummary(weights, today);
  const preg = activePregnancy(data.settings);
  const scan = scans.at(-1);
  const state = goalState({
    goals, settings: data.settings, model, logs: data.logs, today,
    body: { weightLb: workingWeight(weight, today), lossRateLbPerWeek: weight.rate, leanLb: scan && !preg ? fatFreeLb(scan) : null },
    prediction: prediction?.date === today ? prediction : null,
  });
  const g = preg ? gestation(today, preg) : null;
  const trimester = g ? g.trimester : null;
  const gain = preg && g ? gainStatus(weights, today, g.weeks, preg.positiveTestDate, data.settings.heightIn) : null;
  return {
    state, scans, weights, workouts, meals, gain, phase: phaseFor(today, model).phase,
    input: {
      state,
      activityKcal: averageActivity(today, workouts, wear.rows),
      todayWorkoutKcal: workouts.filter((w) => w.date === today).reduce((s, w) => s + workoutKcal(w), 0),
      // In pregnancy, weight gain isn't stored energy alone (baby, fluid, placenta), so the learned burn
      // would mislead; the gain range does the steering instead.
      learned: preg ? null : learnBurn(weights, intakeByDay(meals), addDays(today, -1)),
      todayActiveSoFarKcal: wear.rows.find((w) => w.date === today)?.activeKcal ?? null,
      todayActiveThroughHour: wear.rows.find((w) => w.date === today)?.through ?? null,
      localHour,
      gainNudgeKcal: gain?.nudgeKcal ?? 0,
      trimester,
      aiAdjustKcal: ai?.adjustKcal ?? 0,
      aiProteinG: ai?.proteinG ?? null,
      recentBurns: recent.rows.map((r) => r.burn),
    },
  };
}

/**
 * Work out today's targets and save them. A changed number gets a new reason ("Target is now 1,900,
 * up 50, because ..."); an unchanged one keeps the reason it had.
 */
export async function recomputeTargets(today: string): Promise<TargetRow | null> {
  const { input, gain } = await inputsFor(today);
  const { rows: own } = await q<TargetRow>(`SELECT ${TARGET_COLS} FROM targets WHERE date=$1`, [today]);
  const dayStart = own[0]?.inputs?.parts?.dayStartBurnKcal ?? own[0]?.burnEstimate ?? null;
  // Hold any raise already shown today, unless a logged workout has since been taken off.
  const ownParts = own[0]?.inputs?.parts;
  const held = ownParts && (ownParts.todayWorkoutKcal ?? 0) <= Math.round(input.todayWorkoutKcal) ? ownParts.todayAdjustKcal : 0;
  const t = computeTargets({
    ...input,
    todayAdjustHeldKcal: held,
    recentBurns: dayStart !== null ? [...input.recentBurns, dayStart] : input.recentBurns,
  });
  if (!t) return null;
  t.parts.dayStartBurnKcal = dayStart ?? t.parts.burnKcal;
  t.gain = gain;
  const { rows: prevRows } = await q<TargetRow & { changedAt: string }>(`SELECT ${TARGET_COLS} FROM targets WHERE date <= $1 ORDER BY date DESC LIMIT 1`, [today]);
  const prev = prevRows[0] ?? null;
  const why = explainChange(prev?.inputs ?? null, t);
  const reason = why ?? prev?.reason ?? null;
  await q(
    `INSERT INTO targets (date, kcal, protein_g, carbs_g, fat_g, burn_estimate, mode, reason, inputs, changed_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9, now())
     ON CONFLICT (date) DO UPDATE SET kcal=$2, protein_g=$3, carbs_g=$4, fat_g=$5, burn_estimate=$6, mode=$7, reason=$8, inputs=$9,
       changed_at = CASE WHEN $10 THEN now() ELSE targets.changed_at END`,
    [today, t.kcal, t.proteinG, t.carbsG, t.fatG, t.parts.burnKcal, t.mode, reason, JSON.stringify(t), why !== null],
  );
  const { rows } = await q<TargetRow>(`SELECT ${TARGET_COLS} FROM targets WHERE date=$1`, [today]);
  return rows[0] ?? null;
}

/** Recompute, but never let a targets problem break the save that triggered it. */
export async function recomputeQuietly(today: string) {
  try {
    await recomputeTargets(today);
  } catch (e) {
    console.error(`Targets not recomputed: ${(e as Error).message}`);
  }
}

/** Is a review due? Weekly, or after a new DEXA or a change of mode since the last one. */
function reviewDue(last: Review | null, mode: string, dexaDate: string | null, today: string): boolean {
  if (!last) return true;
  if (last.date <= addDays(today, -7)) return true;
  if (dexaDate && (!last.dexaDate || dexaDate > last.dexaDate)) return true;
  return last.mode !== mode;
}

const REVIEW_SYSTEM = `You are the nutrition side of Bloom, a private health app for one woman who is trying to conceive.
Her goals are ranked: conceiving and carrying a pregnancy always comes first; a small weight goal comes after.
Bloom's code has already computed her calorie and macro targets from her DEXA lean mass, activity, food logs and weight trend,
under hard limits you can't change: calories never below 35 kcal per kg of lean mass plus workouts, a deficit of at most 250 kcal
and only from her period to ovulation, at most 0.5 lb a week of loss, protein at least 1.4 g per kg of goal weight, fat at least 25%; in pregnancy, carbs
90 to 150 g a day (Lily Nichols' moderate range), spread across meals and paired with protein and fat.
Read the numbers and propose today's targets (calories, protein, carbs, fat). Stay close to the code's numbers unless the data
clearly says otherwise. Explain your reasoning in 2 or 3 short plain sentences she would understand, warm and direct.
Never praise losing faster, never use red-flag words like "over budget", and don't diagnose anything.`;

const REVIEW_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["kcal", "proteinG", "carbsG", "fatG", "reasoning"],
  properties: {
    kcal: { type: "integer" }, proteinG: { type: "integer" }, carbsG: { type: "integer" }, fatG: { type: "integer" },
    reasoning: { type: "string" },
  },
};

/** Ask Claude for targets, clamp them, and apply a small move or hold a bigger one for her to accept. */
export async function reviewTargets(today: string): Promise<Review> {
  const ctx = await inputsFor(today);
  const t = computeTargets(ctx.input);
  if (!t) throw new HttpError(409, "Log your weight once so Bloom has something to work from.");
  const week = addDays(today, -7);
  const logged = ctx.meals.filter((m) => m.date >= week && m.date < today);
  const days = new Set(logged.map((m) => m.date)).size;
  const sum = (k: "kcal" | "proteinG") => logged.reduce((s, m) => s + m.items.reduce((a, i) => a + i[k], 0), 0);
  const ws = weightSummary(ctx.weights, today);
  const scan = ctx.scans.at(-1);
  const facts = {
    today, mode: t.mode, modeLine: ctx.state.line, phase: ctx.phase,
    codeTargets: { kcal: t.kcal, range: [t.rangeLow, t.rangeHigh], proteinG: t.proteinG, carbsG: t.carbsG, fatG: t.fatG },
    floors: { kcal: t.parts.floorKcal, proteinG: t.proteinFloorG, fatG: t.fatFloorG },
    burn: t.parts,
    weight: { sevenDayAvgLb: ws.avg, lossLbPerWeek: ws.rate },
    dexa: scan ? { date: scan.date, bodyFatPct: scan.bodyFatPct, fatFreeLb: fatFreeLb(scan) } : null,
    workoutsLast14Days: ctx.workouts.filter((w) => w.date >= addDays(today, -14)).map((w) => `${w.date} ${w.type} ${w.minutes ?? "?"} min`),
    food: days ? { daysLogged: days, avgKcal: Math.round(sum("kcal") / days), avgProteinG: Math.round(sum("proteinG") / days) } : null,
  };
  const raw = fakeAi()
    ? { kcal: t.kcal + 60, proteinG: t.proteinG + 5, carbsG: t.carbsG, fatG: t.fatG, reasoning: "Your trend is holding steady and you've been active, so a little more food fits. Protein stays first. (demo mode)" }
    : await askJson<Proposal>({ system: REVIEW_SYSTEM, schema: REVIEW_SCHEMA, effort: "high", maxTokens: 8000, content: [{ type: "text", text: JSON.stringify(facts) }] });
  const { proposal, clamped, small } = clampProposal(raw, t);
  const review: Review = { madeAt: new Date().toISOString(), date: today, proposal, clamped, status: small ? "applied" : "pending", mode: t.mode, dexaDate: scan?.date ?? null };
  if (small) await applyProposal(proposal, t);
  await putSetting("targets_review", review);
  await recomputeTargets(today);
  return review;
}

/** Turn an accepted proposal into a standing nudge to the burn estimate (and protein), within limits. */
async function applyProposal(p: Proposal, t: Targets) {
  const prev = (await getSetting<AiState>("targets_ai")) ?? { adjustKcal: 0, proteinG: null, acceptedAt: null };
  const adjust = Math.max(-TARGET_RULES.maxAiAdjustKcal, Math.min(TARGET_RULES.maxAiAdjustKcal, prev.adjustKcal + (p.kcal - t.kcal)));
  await putSetting("targets_ai", { adjustKcal: adjust, proteinG: p.proteinG, acceptedAt: new Date().toISOString() } satisfies AiState);
}

/**
 * /api/body/targets (main account only):
 *   GET                  → { today, history (60 days), review, reviewDue }   (recomputes today first)
 *   POST ?review=1       → run the AI review now
 *   POST ?accept=1       → accept the pending proposal
 *   POST ?dismiss=1      → keep the code's numbers
 */
export async function targetsRoute(req: VercelRequest, m: string) {
  const today = requestToday(req);
  if (m === "POST") {
    if (req.query.review) {
      await reviewTargets(today);
      return targetsView(today, false);
    }
    const review = await getSetting<Review>("targets_review");
    if (!review || review.status !== "pending") throw new HttpError(409, "Nothing to accept.");
    if (req.query.accept) {
      const { input } = await inputsFor(today);
      const t = computeTargets(input);
      if (t) await applyProposal(clampProposal(review.proposal, t).proposal, t);
      await putSetting("targets_review", { ...review, status: "accepted" });
    } else {
      await putSetting("targets_review", { ...review, status: "dismissed" });
    }
    return targetsView(today, true);
  }
  await rememberOffset(req);
  return targetsView(today, true);
}

async function targetsView(today: string, recompute: boolean) {
  const row = recompute ? await recomputeTargets(today) : (await q<TargetRow>(`SELECT ${TARGET_COLS} FROM targets WHERE date=$1`, [today])).rows[0] ?? null;
  const [hist, review, scans] = await Promise.all([
    q<TargetRow>(`SELECT ${TARGET_COLS} FROM targets WHERE date > $1 ORDER BY date`, [addDays(today, -60)]),
    getSetting<Review>("targets_review"),
    loadScans(),
  ]);
  return {
    today: row,
    // Each day's full burn (typical + that day's movement), so the app can show energy in against out.
    history: hist.rows.map(({ inputs, ...r }) => ({ ...r, outKcal: inputs?.parts ? Math.round(inputs.parts.burnKcal + inputs.parts.todayAdjustKcal) : r.burnEstimate })),
    review,
    reviewDue: !!row && reviewDue(review, row.mode, scans.at(-1)?.date ?? null, today),
  };
}

export type { GoalState };
