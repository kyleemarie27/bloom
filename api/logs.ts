import type { VercelRequest, VercelResponse } from "@vercel/node";
import { getSession, method, requireRole, route } from "./_lib/auth.js";
import { HttpError, q } from "./_lib/db.js";
import { isISODate } from "../shared/dates.js";
import { authorizeUrl, disconnectOura, finishConnect, ouraStatus, syncOura } from "./_lib/oura.js";
import { disconnectStrava, finishStravaConnect, stravaAuthorizeUrl, stravaStatus, syncStrava } from "./_lib/strava.js";
import { cleanDayLog, DAY_COLS, LH_COLS } from "./_lib/rows.js";
import { loadCombos, loadFoods } from "./_lib/food.js";
import { loadTags } from "./_lib/tags.js";
import { loadMeals, localTodayForCron, recomputeQuietly, requestToday } from "./_lib/targets.js";
import { bodyRoute, healthImport, loadActivityGoals, loadScans, loadWeights, loadWorkouts } from "./_lib/body.js";

/**
 * GET  /api/logs            → every day log + LH test + wearable night (small enough for one person's history)
 * PUT  /api/logs  {log}     → save one day as entered by hand (replaces that day's fields)
 *
 * Oura lives here too (Vercel rewrites /api/oura/<step> to /api/logs?oura=<step>):
 *   GET    connect   → off to Oura's sign-in
 *   GET    callback  → back from Oura; saves tokens, pulls 90 nights, returns to Settings
 *   POST   sync      → pull the last 10 nights now
 *   DELETE disconnect
 *   GET    cron      → the daily Vercel cron job (needs CRON_SECRET)
 *
 * Strava the same way (/api/strava/<step> → /api/logs?strava=<step>): connect, callback, sync, disconnect.
 *
 *   POST   /api/body/health-import → Apple Health workouts from the iPhone Shortcut (its own key, no login)
 * Weight, DEXA, workouts and movement goals too (/api/body/<kind> → /api/logs?body=<kind>, see _lib/body.ts).
 */
const main = route(async (req: VercelRequest, res: VercelResponse) => {
  if (req.query.oura) return oura(req, res, String(req.query.oura));
  if (req.query.strava) return strava(req, res, String(req.query.strava));
  if (req.query.body) return bodyRoute(req, res, String(req.query.body));
  if (req.query.evidence) return evidence(req);
  if (req.query.labs) return labs(req);
  const m = method(req, "GET", "PUT");
  if (m === "GET") {
    // Labs, weight, DEXA, workouts, food and tags are hers alone: the partner's view never gets them (CLAUDE.md).
    const partner = (await getSession(req))?.role === "partner";
    const mine = <T,>(f: () => Promise<T[]>) => (partner ? Promise.resolve([] as T[]) : f());
    const [days, lh, nights, status, ev, lab, weights, scans, workouts, activityGoals, meals, foods, combos, tags] = await Promise.all([
      q(`SELECT ${DAY_COLS} FROM day_logs ORDER BY date`),
      q(`SELECT ${LH_COLS} FROM lh_tests ORDER BY date, id`),
      q(`SELECT date, temp_dev AS "tempDev", rhr, hrv${partner ? "" : `, steps, active_kcal AS "activeKcal", active_target_kcal AS "activeTargetKcal", sleep_score AS "sleepScore",
           stress_high_min AS "stressHighMin", recovery_high_min AS "recoveryHighMin", stress_summary AS "stressSummary", resilience,
           vascular_age AS "vascularAge", vo2_max::float AS "vo2Max"`}
         FROM wearable_days WHERE date > now() - interval '400 days' ORDER BY date`),
      ouraStatus(req),
      q("SELECT id, date, kind, text, source, created_at AS \"createdAt\" FROM evidence ORDER BY date DESC, id DESC"),
      mine(async () => (await q(`SELECT id, date, panel, test, value_num AS "valueNum", value_text AS "valueText", unit, ref_low AS "refLow", ref_high AS "refHigh", flag, status, source FROM lab_results ORDER BY date, test`)).rows),
      mine(loadWeights),
      mine(loadScans),
      mine(loadWorkouts),
      mine(loadActivityGoals),
      mine(() => loadMeals(120)),
      mine(() => loadFoods()),
      mine(loadCombos),
      mine(() => loadTags()),
    ]);
    const stravaInfo = partner ? undefined : await stravaStatus(req);
    return { dayLogs: days.rows, lhTests: lh.rows, wearable: nights.rows, oura: status, strava: stravaInfo, evidence: ev.rows, labs: lab, weights, scans, workouts, activityGoals, meals, foods, combos, tags };
  }
  await requireRole(req, "me");
  const log = cleanDayLog(req.body?.log);
  const { rows } = await q(
    `INSERT INTO day_logs (date, flow, intercourse, symptoms, mood, cervical_mucus, bbt, pregnancy_test, notes, ovulation, preg, source, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'manual',now())
     ON CONFLICT (date) DO UPDATE SET
       flow=$2, intercourse=$3, symptoms=$4, mood=$5, cervical_mucus=$6, bbt=$7, pregnancy_test=$8, notes=$9, ovulation=$10, preg=$11,
       source='manual', batch_id=NULL, updated_at=now()
     RETURNING ${DAY_COLS}`,
    [log.date, log.flow, log.intercourse, log.symptoms, log.mood, log.cervical_mucus, log.bbt, log.pregnancy_test, log.notes, log.ovulation, log.preg ? JSON.stringify(log.preg) : null],
  );
  // A period or a positive test can change the day's mode, and with it the calorie target.
  await recomputeQuietly(requestToday(req));
  return { log: rows[0] };
});

function redirect(res: VercelResponse, to: string) {
  res.statusCode = 302;
  res.setHeader("Location", to);
  res.end();
}

async function oura(req: VercelRequest, res: VercelResponse, step: string) {
  await requireRole(req, "me");
  if (step === "connect") {
    method(req, "GET");
    return redirect(res, await authorizeUrl(req));
  }
  if (step === "callback") {
    method(req, "GET");
    try {
      if (req.query.error) throw new HttpError(400, req.query.error === "access_denied" ? "You cancelled the Oura sign-in." : `Oura said: ${req.query.error}`);
      await finishConnect(req, req.query.code, req.query.state);
      return redirect(res, "/#/settings/oura-connected");
    } catch (e) {
      return redirect(res, `/#/settings/oura-failed/${encodeURIComponent((e as Error).message.slice(0, 160))}`);
    }
  }
  if (step === "sync") {
    method(req, "POST");
    const saved = await syncOura(10);
    // Strava rides along (Ladder's sessions), on its own: a Strava problem never stops the nights.
    await syncStrava().catch((e) => console.error(`Strava sync skipped: ${(e as Error).message}`));
    if (saved) await recomputeQuietly(requestToday(req)); // new activity can move the targets
    return { saved, oura: await ouraStatus(req) };
  }
  if (step === "disconnect") {
    method(req, "DELETE");
    await disconnectOura();
    return { oura: await ouraStatus(req) };
  }
  throw new HttpError(404, "Not found");
}

async function strava(req: VercelRequest, res: VercelResponse, step: string) {
  await requireRole(req, "me");
  if (step === "connect") {
    method(req, "GET");
    return redirect(res, await stravaAuthorizeUrl(req));
  }
  if (step === "callback") {
    method(req, "GET");
    try {
      if (req.query.error) throw new HttpError(400, req.query.error === "access_denied" ? "You cancelled the Strava sign-in." : `Strava said: ${req.query.error}`);
      await finishStravaConnect(req.query.code, req.query.state, req.query.scope);
      return redirect(res, "/#/settings/strava-connected");
    } catch (e) {
      return redirect(res, `/#/settings/strava-failed/${encodeURIComponent((e as Error).message.slice(0, 160))}`);
    }
  }
  if (step === "sync") {
    method(req, "POST");
    const saved = await syncStrava();
    if (saved) await recomputeQuietly(requestToday(req));
    return { saved, strava: await stravaStatus(req) };
  }
  if (step === "disconnect") {
    method(req, "DELETE");
    await disconnectStrava();
    return { strava: await stravaStatus(req) };
  }
  throw new HttpError(404, "Not found");
}

/** Vercel's cron job sends "Authorization: Bearer $CRON_SECRET". Without the secret set, the cron does nothing. */
const cron = route(
  async (req: VercelRequest) => {
    const secret = process.env.CRON_SECRET;
    if (!secret || req.headers.authorization !== `Bearer ${secret}`) throw new HttpError(401, "Not allowed.");
    const saved = await syncOura(10);
    // Strava on its own: a Strava problem never stops the Oura nights.
    await syncStrava().catch((e) => console.error(`Strava sync skipped: ${(e as Error).message}`));
    await recomputeQuietly(await localTodayForCron());
    return { saved };
  },
  { public: true },
);

/** The iPhone Shortcut's Apple Health import: its own key instead of a login (see _lib/body.ts). */
const health = route(healthImport, { public: true });

export default function handler(req: VercelRequest, res: VercelResponse) {
  if (req.query.oura === "cron") return cron(req, res);
  if (req.query.body === "health-import") return health(req, res);
  return main(req, res);
}

const str = (v: unknown, n: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : null);
const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);

/**
 * Evidence: notes, dated observations and outside analyses that inform the prediction.
 *   POST   ?evidence=1 {items: [{date, kind, text, data?}]}   add (kind: note | event | analysis)
 *   PATCH  ?evidence=1&id=… {date?, kind?, text?}   correct one
 *   DELETE ?evidence=1&id=…
 */
async function evidence(req: VercelRequest) {
  await requireRole(req, "me");
  const m = method(req, "POST", "PATCH", "DELETE");
  if (m === "DELETE") {
    await q("DELETE FROM evidence WHERE id=$1", [Number(req.query.id)]);
    return { ok: true };
  }
  if (m === "PATCH") {
    const id = Number(req.query.id);
    const b = req.body ?? {};
    const text = b.text === undefined ? undefined : str(b.text, 2000);
    if (!Number.isInteger(id) || text === null) throw new HttpError(400, "A note needs some text.");
    if (b.date !== undefined && !isISODate(b.date)) throw new HttpError(400, "That date doesn't look right.");
    const kind = b.kind === undefined ? undefined : ["note", "event", "analysis"].includes(b.kind) ? b.kind : "note";
    await q(
      "UPDATE evidence SET date = COALESCE($2, date), kind = COALESCE($3, kind), text = COALESCE($4, text) WHERE id=$1",
      [id, b.date ?? null, kind ?? null, text ?? null],
    );
    return { ok: true };
  }
  const items = Array.isArray(req.body?.items) ? req.body.items.slice(0, 200) : [];
  let n = 0;
  for (const it of items) {
    const text = str(it?.text, 2000);
    if (!isISODate(it?.date) || !text) continue;
    const kind = ["note", "event", "analysis"].includes(it.kind) ? it.kind : "note";
    await q("INSERT INTO evidence (date, kind, text, data, source) VALUES ($1,$2,$3,$4,$5)", [it.date, kind, text, it.data ? JSON.stringify(it.data) : null, str(it.source, 40) ?? "manual"]);
    n++;
  }
  return { saved: n };
}

/**
 * Lab results, saved only after she's reviewed them.
 *   POST   ?labs=1 {results: [{date, panel, test, value, unit, refLow, refHigh, flag, status}], source}
 *          A row for the same date and test replaces the earlier one (so a final result replaces "pending").
 *   DELETE ?labs=1&id=…
 */
async function labs(req: VercelRequest) {
  await requireRole(req, "me");
  const m = method(req, "POST", "DELETE");
  if (m === "DELETE") {
    await q("DELETE FROM lab_results WHERE id=$1", [Number(req.query.id)]);
    return { ok: true };
  }
  const rows = Array.isArray(req.body?.results) ? req.body.results.slice(0, 400) : [];
  const source = str(req.body?.source, 40) ?? "manual";
  let n = 0;
  for (const r of rows) {
    const test = str(r?.test, 120);
    if (!isISODate(r?.date) || !test) continue;
    const vNum = typeof r.value === "number" ? r.value : num(r.valueNum ?? (typeof r.value === "string" && /^[<>]?\s*-?\d+(\.\d+)?$/.test(r.value.trim()) ? r.value.replace(/[<>\s]/g, "") : null));
    const vText = vNum === null || (typeof r.value === "string" && /[<>]/.test(r.value)) ? str(typeof r.value === "string" ? r.value : r.valueText, 120) : null;
    const status = r.status === "pending" ? "pending" : "final";
    await q(
      `INSERT INTO lab_results (date, panel, test, value_num, value_text, unit, ref_low, ref_high, flag, status, source)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (date, test) DO UPDATE SET panel=$2, value_num=$4, value_text=$5, unit=$6, ref_low=$7, ref_high=$8, flag=$9, status=$10, source=$11, created_at=now()`,
      [r.date, str(r.panel, 60), test, vNum, vText, str(r.unit, 40), num(r.refLow), num(r.refHigh), ["low", "high"].includes(r.flag) ? r.flag : null, status, source],
    );
    n++;
  }
  return { saved: n };
}
