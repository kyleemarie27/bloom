import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { readHealthImport } from "../../shared/appleHealth.js";
import { cleanBodyScan, weightSummary, type BodyScan, type WeightEntry } from "../../shared/body.js";
import { isISODate } from "../../shared/dates.js";
import { addWorkout, countsTowardGoal, DEFAULT_ACTIVITY_GOALS, WORKOUT_TYPES, type ActivityGoal, type Workout } from "../../shared/workouts.js";
import { method, requireRole } from "./auth.js";
import { HttpError, q } from "./db.js";
import { foodRoute } from "./food.js";
import { dayEntryRoute, saveTag, tagsRoute } from "./tags.js";
import { localTodayForCron, recomputeQuietly, requestToday, targetsRoute } from "./targets.js";

/**
 * Weight, DEXA, workouts and movement goals (docs/PRD.md, Phase 1). Main account only: every route here
 * starts with requireRole(req, "me"), so the partner's login gets 403.
 * Served at /api/body/<kind> (rewritten to /api/logs?body=<kind>):
 *   weights          GET, POST {date, lb, takenAt?}, DELETE ?id
 *   scans            GET, POST {scan, pdf?}, DELETE ?id
 *   scan-pdf         GET ?id → the original PDF
 *   workouts         GET, POST {workout}, DELETE ?id
 *   activity-goals   GET, PUT {goals}
 *   meals, foods, combos   food logging (see _lib/food.ts)
 *   tags, day-entry  tags and the day story (see _lib/tags.ts)
 *   targets          GET, POST ?review | ?accept | ?dismiss (see _lib/targets.ts)
 *   health-token     GET (is one set, last used), POST (make a new one, shown once), DELETE
 * And one route that isn't behind the login: /api/body/health-import, for the iPhone Shortcut (healthImport below).
 */
export const WEIGHT_COLS = `id, date, taken_at AS "takenAt", lb, source`;
export const SCAN_COLS = `id, date, provider, body_fat_pct AS "bodyFatPct", total_lb AS "totalLb", fat_lb AS "fatLb", lean_lb AS "leanLb",
  bmc_lb AS "bmcLb", visceral_fat AS "visceralLb", bmd, bone_density_t AS "boneT", bone_density_z AS "boneZ", regions,
  (pdf IS NOT NULL) AS "hasPdf", source`;
export const WORKOUT_COLS = `id, date, type, minutes, kcal, start_at AS "startAt", label, source, external_id AS "externalId"`;

const MAX_PDF = 4_000_000;

export async function loadWeights(): Promise<WeightEntry[]> {
  return (await q<WeightEntry>(`SELECT ${WEIGHT_COLS} FROM weights ORDER BY date, taken_at NULLS FIRST, id`)).rows;
}
export async function loadScans(): Promise<BodyScan[]> {
  return (await q<BodyScan>(`SELECT ${SCAN_COLS} FROM body_scans ORDER BY date, id`)).rows;
}
export async function loadWorkouts(): Promise<Workout[]> {
  return (await q<Workout>(`SELECT ${WORKOUT_COLS} FROM workouts WHERE date > now() - interval '400 days' ORDER BY date, start_at NULLS FIRST, id`)).rows;
}
export async function loadActivityGoals(): Promise<ActivityGoal[]> {
  const { rows } = await q<ActivityGoal>(`SELECT type AS kind, per_week AS "perWeek", up_to AS "upTo", active FROM activity_goals`);
  if (rows.length) return DEFAULT_ACTIVITY_GOALS.map((d) => rows.find((r) => r.kind === d.kind) ?? d);
  await saveActivityGoals(DEFAULT_ACTIVITY_GOALS);
  return DEFAULT_ACTIVITY_GOALS;
}

async function saveActivityGoals(goals: ActivityGoal[]) {
  for (const g of goals) {
    await q(
      `INSERT INTO activity_goals (type, per_week, up_to, active) VALUES ($1,$2,$3,$4)
       ON CONFLICT (type) DO UPDATE SET per_week=$2, up_to=$3, active=$4`,
      [g.kind, g.perWeek, g.upTo ?? null, g.active],
    );
  }
}

function cleanActivityGoals(raw: unknown): ActivityGoal[] {
  const list = Array.isArray(raw) ? raw : [];
  return DEFAULT_ACTIVITY_GOALS.map((d) => {
    const x = list.find((g: any) => g?.kind === d.kind) as any;
    if (!x) return d;
    const per = Math.max(0, Math.min(14, Math.round(Number(x.perWeek))));
    const upTo = x.upTo == null || x.upTo === "" ? null : Math.max(per, Math.min(14, Math.round(Number(x.upTo))));
    return { kind: d.kind, perWeek: Number.isFinite(per) ? per : d.perWeek, upTo: Number.isFinite(upTo as number) ? upTo : null, active: x.active !== false };
  });
}

export function cleanWorkout(x: any, source = "manual"): Workout {
  if (!x || !isISODate(x.date)) throw new HttpError(400, "A workout needs a date.");
  const type = WORKOUT_TYPES.includes(x.type) ? x.type : null;
  if (!type) throw new HttpError(400, "Pick a workout type.");
  const int = (v: unknown, hi: number) => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Math.max(0, Math.min(hi, Math.round(Number(v)))) : null);
  return {
    date: x.date, type, minutes: int(x.minutes, 24 * 60), kcal: int(x.kcal, 5000),
    startAt: typeof x.startAt === "string" && !Number.isNaN(Date.parse(x.startAt)) ? new Date(x.startAt).toISOString() : null,
    label: typeof x.label === "string" ? x.label.slice(0, 60) : null,
    source: typeof x.source === "string" ? x.source.slice(0, 30) : source,
    externalId: typeof x.externalId === "string" ? x.externalId.slice(0, 80) : null,
  };
}

/**
 * Save a workout, merging it into the same session if it's already there (a quick log that Oura
 * later syncs, or Oura sending a session twice). Returns the stored row and whether it merged.
 */
export async function saveWorkout(w: Workout): Promise<{ workout: Workout; merged: boolean }> {
  const { rows } = await q<Workout>(
    `SELECT ${WORKOUT_COLS} FROM workouts WHERE date=$1 OR ($2::text IS NOT NULL AND external_id=$2) ORDER BY id`,
    [w.date, w.externalId ?? null],
  );
  const { saved, merged } = addWorkout(rows, w);
  const vals = [saved.date, saved.type, saved.minutes, saved.kcal, saved.startAt ?? null, saved.label ?? null, saved.source, saved.externalId ?? null, countsTowardGoal(saved.type)];
  if (merged && saved.id) {
    const r = await q<Workout>(
      `UPDATE workouts SET date=$1, type=$2, minutes=$3, kcal=$4, start_at=$5, label=$6, source=$7, external_id=$8, counts_toward_goal=$9
       WHERE id=$10 RETURNING ${WORKOUT_COLS}`,
      [...vals, saved.id],
    );
    return { workout: r.rows[0], merged };
  }
  const r = await q<Workout>(
    `INSERT INTO workouts (date, type, minutes, kcal, start_at, label, source, external_id, counts_toward_goal)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING ${WORKOUT_COLS}`,
    vals,
  );
  return { workout: r.rows[0], merged: false };
}

/**
 * The weight-loss goal is met once the 7-day average reaches its target. Mark it ended then, so a
 * later water swing above the target doesn't restart weight loss: the set point takes over for good.
 */
async function markLossGoalMet(date: string) {
  const { rows } = await q<{ target: number | null }>(`SELECT target FROM goals WHERE kind='lose' AND active AND ended IS NULL`);
  const target = rows[0]?.target;
  if (target == null) return;
  const avg = weightSummary(await loadWeights(), date).avg;
  if (avg !== null && avg <= target) await q(`UPDATE goals SET ended=$1, updated_at=now() WHERE kind='lose'`, [date]);
}

const idOf = (req: VercelRequest) => {
  const id = Number(req.query.id);
  if (!Number.isInteger(id)) throw new HttpError(400, "Missing id.");
  return id;
};

/**
 * Apple Health import key. The Shortcut can't log in, so it sends "Authorization: Bearer <key>".
 * Only a hash is stored; the key is shown once when made. It opens health-import and nothing else.
 */
interface HealthKey { hash: string; createdAt: string; lastUsed: string | null; lastCount: number | null }
const sha256 = (s: string) => createHash("sha256").update(s).digest();

async function loadHealthKey(): Promise<HealthKey | null> {
  const { rows } = await q<{ value: HealthKey }>("SELECT value FROM settings WHERE key='health_import'");
  return rows[0]?.value ?? null;
}
async function storeHealthKey(k: HealthKey) {
  await q("INSERT INTO settings (key, value) VALUES ('health_import', $1) ON CONFLICT (key) DO UPDATE SET value=$1", [JSON.stringify(k)]);
}
const keyStatus = (k: HealthKey | null) => (k ? { set: true, createdAt: k.createdAt, lastUsed: k.lastUsed, lastCount: k.lastCount } : { set: false });

async function healthKeyRoute(req: VercelRequest) {
  const m = method(req, "GET", "POST", "DELETE");
  if (m === "DELETE") {
    await q("DELETE FROM settings WHERE key='health_import'");
    return { status: keyStatus(null) };
  }
  if (m === "POST") {
    const key = `bloom_${randomBytes(24).toString("base64url")}`;
    const k: HealthKey = { hash: sha256(key).toString("hex"), createdAt: new Date().toISOString(), lastUsed: null, lastCount: null };
    await storeHealthKey(k);
    return { key, status: keyStatus(k) };
  }
  return { status: keyStatus(await loadHealthKey()) };
}

/**
 * POST /api/body/health-import with "Authorization: Bearer <key>": save Apple Health workouts.
 * Each one goes through saveWorkout, so a session Oura or a quick log already has is merged, not doubled,
 * and sending the same day twice changes nothing. Answers with counts only, never her data.
 */
export async function healthImport(req: VercelRequest) {
  method(req, "POST");
  const given = String(req.headers.authorization ?? "").match(/^Bearer\s+(\S{20,200})$/)?.[1];
  const k = await loadHealthKey();
  if (!given || !k || !timingSafeEqual(sha256(given), Buffer.from(k.hash, "hex"))) {
    // Never the key itself: only which part was wrong, so a phone that can't get in shows in the logs.
    console.warn(`Health import refused: ${!k ? "no key made in Bloom" : !req.headers.authorization ? "no Authorization header" : !given ? "Authorization isn't \"Bearer <key>\"" : "key doesn't match the newest one"}`);
  }
  if (!given || !k || !timingSafeEqual(sha256(given), Buffer.from(k.hash, "hex"))) throw new HttpError(401, "That import key isn't right. Make a new one in Bloom → Settings → Apple Health.");
  let body = req.body;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      throw new HttpError(400, "Send the workouts as JSON.");
    }
  }
  const { workouts, tags, skipped } = readHealthImport(body);
  console.log(`Health import: ${workouts.length} workouts, ${tags.length} meditations${skipped.length ? `; skipped: ${skipped.join(" | ").slice(0, 300)}` : ""}`);
  let added = 0, merged = 0;
  for (const w of workouts) {
    const r = await saveWorkout(w);
    if (r.merged) merged++;
    else added++;
  }
  for (const t of tags) {
    const r = await saveTag(t);
    if (r.merged) merged++;
    else added++;
  }
  await storeHealthKey({ ...k, lastUsed: new Date().toISOString(), lastCount: workouts.length + tags.length });
  if (workouts.length) await recomputeQuietly(await localTodayForCron());
  return { ok: true, added, merged, skipped };
}

export async function bodyRoute(req: VercelRequest, res: VercelResponse, kind: string) {
  await requireRole(req, "me");
  if (kind === "weights") {
    const m = method(req, "GET", "POST", "DELETE");
    if (m === "DELETE") {
      await q("DELETE FROM weights WHERE id=$1", [idOf(req)]);
      await recomputeQuietly(requestToday(req));
      return { ok: true };
    }
    if (m === "POST") {
      const { date, lb, takenAt } = req.body ?? {};
      const n = Number(lb);
      if (!isISODate(date)) throw new HttpError(400, "Pick a date.");
      if (!Number.isFinite(n) || n < 60 || n > 500) throw new HttpError(400, "That weight doesn't look right.");
      const at = typeof takenAt === "string" && !Number.isNaN(Date.parse(takenAt)) ? takenAt : null;
      const r = await q<WeightEntry>(`INSERT INTO weights (date, taken_at, lb) VALUES ($1,$2,$3) RETURNING ${WEIGHT_COLS}`, [date, at, Math.round(n * 10) / 10]);
      await markLossGoalMet(date);
      await recomputeQuietly(requestToday(req));
      return { weight: r.rows[0] };
    }
    return { weights: await loadWeights() };
  }
  if (kind === "scans") {
    const m = method(req, "GET", "POST", "DELETE");
    if (m === "DELETE") {
      await q("DELETE FROM body_scans WHERE id=$1", [idOf(req)]);
      await recomputeQuietly(requestToday(req));
      return { ok: true };
    }
    if (m === "POST") {
      const s = cleanBodyScan(req.body?.scan);
      if (!s) throw new HttpError(400, "A scan needs a date and at least body fat, fat or lean mass.");
      const pdf = typeof req.body?.pdf === "string" && req.body.pdf.length * 0.75 <= MAX_PDF ? Buffer.from(req.body.pdf, "base64") : null;
      const r = await q<BodyScan>(
        `INSERT INTO body_scans (date, provider, body_fat_pct, total_lb, fat_lb, lean_lb, bmc_lb, visceral_fat, bmd, bone_density_t, bone_density_z, regions, pdf, source)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING ${SCAN_COLS}`,
        [s.date, s.provider, s.bodyFatPct, s.totalLb, s.fatLb, s.leanLb, s.bmcLb, s.visceralLb, s.bmd, s.boneT, s.boneZ,
          s.regions ? JSON.stringify(s.regions) : null, pdf, req.body?.source === "pdf" ? "pdf" : "manual"],
      );
      await recomputeQuietly(requestToday(req));
      return { scan: r.rows[0] };
    }
    return { scans: await loadScans() };
  }
  if (kind === "scan-pdf") {
    method(req, "GET");
    const { rows } = await q<{ pdf: Buffer | null; date: string }>("SELECT pdf, date FROM body_scans WHERE id=$1", [idOf(req)]);
    if (!rows[0]?.pdf) throw new HttpError(404, "No PDF stored for this scan.");
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename="dexa-${rows[0].date}.pdf"`);
    res.status(200).send(rows[0].pdf);
    return undefined;
  }
  if (kind === "workouts") {
    const m = method(req, "GET", "POST", "DELETE");
    if (m === "DELETE") {
      await q("DELETE FROM workouts WHERE id=$1", [idOf(req)]);
      await recomputeQuietly(requestToday(req));
      return { ok: true };
    }
    if (m === "POST") {
      const out = await saveWorkout(cleanWorkout({ ...req.body?.workout, source: "manual", externalId: null }));
      await recomputeQuietly(requestToday(req));
      return out;
    }
    return { workouts: await loadWorkouts() };
  }
  if (kind === "health-token") return healthKeyRoute(req);
  if (kind === "meals" || kind === "foods" || kind === "combos") return foodRoute(req, kind);
  if (kind === "tags") return tagsRoute(req);
  if (kind === "day-entry") return dayEntryRoute(req);
  if (kind === "targets") return targetsRoute(req, method(req, "GET", "POST"));
  if (kind === "activity-goals") {
    const m = method(req, "GET", "PUT");
    if (m === "PUT") await saveActivityGoals(cleanActivityGoals(req.body?.goals));
    return { goals: await loadActivityGoals() };
  }
  throw new HttpError(404, "Not found.");
}
