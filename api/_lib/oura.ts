import type { VercelRequest } from "@vercel/node";
import { randomBytes } from "node:crypto";
import { addDays } from "../../shared/dates.js";
import { classifyActivity, type Workout } from "../../shared/workouts.js";
import { saveWorkout } from "./body.js";
import { saveTag } from "./tags.js";
import { ouraTagName, type Tag } from "../../shared/tags.js";
import { getPool, HttpError, q } from "./db.js";

/**
 * Oura, over its OAuth2 API (v2). Bloom keeps the tokens in the settings table (key 'oura'),
 * never sends them to the browser, and pulls three numbers per night (skin temperature deviation,
 * lowest resting heart rate and average HRV), plus each day's steps, active calories and sleep score,
 * and workouts. Workouts need the "workout" scope: sign-ins from before it was added skip them until
 * she reconnects (Settings → Oura says so).
 *
 * Setup (once): register an app at https://cloud.ouraring.com/oauth/applications with the redirect
 * URI https://<your Bloom domain>/api/oura/callback, then add OURA_CLIENT_ID and OURA_CLIENT_SECRET
 * in Vercel. Settings → Oura → Connect does the rest.
 */
const AUTHORIZE = "https://cloud.ouraring.com/oauth/authorize";
const TOKEN = "https://api.ouraring.com/oauth/token";
const API = "https://api.ouraring.com/v2/usercollection";
/**
 * Bloom asks Oura for no scopes in particular, so Oura grants every one the Bloom app is approved for
 * (her app's page at cloud.ouraring.com: tick a box there and the next sign-in has it). This is only
 * the record for sign-ins where Oura doesn't say what it granted.
 */
const SCOPES = "*";

interface Tokens {
  access: string;
  refresh: string;
  /** ms since epoch */
  expiresAt: number;
  connectedAt: string;
  lastSync?: string | null;
  lastError?: string | null;
  /** The scopes Oura granted this sign-in (what it asked for, if Oura didn't say). Missing on old sign-ins. */
  scopes?: string | null;
  /** Collections Oura refused on the last sync although the nights came through: a permission left unticked. */
  refused?: string[];
  /** Parts that have had their first 90-day pull; any other part reaches back 90 days on its next sync. */
  filled?: string[];
  /** What the last sync got back from Oura, per part ("workouts": 4), so Settings can show it. */
  counts?: Record<string, number> | null;
}

export interface OuraStatus {
  /** OURA_CLIENT_ID and OURA_CLIENT_SECRET are set. */
  configured: boolean;
  connected: boolean;
  lastSync: string | null;
  lastError: string | null;
  /** The redirect URI to register with Oura. */
  redirectUri: string;
  /** This sign-in can read workouts. False means: reconnect once to bring them in. */
  workouts: boolean;
  /** This sign-in can read meditation and breathing sessions. False means: reconnect once. */
  sessions: boolean;
  /** Oura is refusing these even though Bloom asked (an unticked box on Oura's screen): "workout", "session", "daily_activity". */
  refused: string[];
  /** The scopes Oura granted at the last sign-in. */
  granted: string | null;
  /** What the last sync got back from Oura, per part. */
  counts: Record<string, number> | null;
}

export const ouraConfigured = () => !!(process.env.OURA_CLIENT_ID && process.env.OURA_CLIENT_SECRET);

export function redirectUri(req: VercelRequest): string {
  if (process.env.OURA_REDIRECT_URI) return process.env.OURA_REDIRECT_URI;
  const host = (req.headers["x-forwarded-host"] as string | undefined) ?? req.headers.host ?? "localhost:5173";
  const local = /^localhost|^127\./.test(host);
  return `${local ? "http" : "https"}://${host}/api/oura/callback`;
}

/** "*" means: whatever her Oura app allows; a refusal on a sync then says what it doesn't. */
/** Oura writes granted scopes as "extapi:workout extapi:tag ...": compare the bare names. */
export const scopeList = (scopes: string | null | undefined) => (scopes ?? "").split(/[ ,]+/).filter(Boolean).map((x) => x.replace(/^.*:/, "").toLowerCase());
const granted = (t: Tokens | null, s: string) => t?.scopes === "*" || scopeList(t?.scopes).includes(s);
const hasScope = (t: Tokens | null, s: string) => granted(t, s) && !t?.refused?.includes(s);
const hasWorkoutScope = (t: Tokens | null) => hasScope(t, "workout");
const hasSessionScope = (t: Tokens | null) => hasScope(t, "session");

async function load(): Promise<Tokens | null> {
  const { rows } = await q<{ value: Tokens }>("SELECT value FROM settings WHERE key='oura'");
  return rows[0]?.value ?? null;
}

async function store(t: Tokens) {
  await q("INSERT INTO settings (key, value) VALUES ('oura', $1) ON CONFLICT (key) DO UPDATE SET value=$1", [JSON.stringify(t)]);
}

export async function ouraStatus(req: VercelRequest): Promise<OuraStatus> {
  const t = await load();
  return {
    configured: ouraConfigured(),
    connected: !!t,
    lastSync: t?.lastSync ?? null,
    lastError: t?.lastError ?? null,
    redirectUri: redirectUri(req),
    workouts: hasWorkoutScope(t),
    sessions: hasSessionScope(t),
    refused: t?.refused ?? [],
    granted: t?.scopes && t.scopes !== "*" ? scopeList(t.scopes).join(" ") : null,
    counts: t?.counts ?? null,
  };
}

/** Where to send the browser to start connecting. The state is checked on the way back. */
export async function authorizeUrl(req: VercelRequest): Promise<string> {
  if (!ouraConfigured()) throw new HttpError(400, "Add OURA_CLIENT_ID and OURA_CLIENT_SECRET in Vercel first.");
  const state = randomBytes(24).toString("base64url");
  await q("INSERT INTO settings (key, value) VALUES ('oura_state', $1) ON CONFLICT (key) DO UPDATE SET value=$1", [
    JSON.stringify({ state, at: Date.now() }),
  ]);
  const u = new URL(AUTHORIZE);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("client_id", process.env.OURA_CLIENT_ID!);
  u.searchParams.set("redirect_uri", redirectUri(req));
  u.searchParams.set("state", state);
  return u.toString();
}

async function tokenRequest(body: Record<string, string>): Promise<Pick<Tokens, "access" | "refresh" | "expiresAt" | "scopes">> {
  const res = await fetch(TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ ...body, client_id: process.env.OURA_CLIENT_ID!, client_secret: process.env.OURA_CLIENT_SECRET! }),
  });
  const data = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; error?: string };
  if (!res.ok || !data.access_token || !data.refresh_token) {
    throw new HttpError(502, `Oura didn't accept the sign-in (${data.error ?? res.status}).`);
  }
  return {
    access: data.access_token, refresh: data.refresh_token, expiresAt: Date.now() + (data.expires_in ?? 86400) * 1000,
    // What Oura actually granted: her consent screen can untick some. Kept as before when Oura doesn't say.
    ...(typeof data.scope === "string" && data.scope.trim() ? { scopes: data.scope.trim() } : {}),
  };
}

/** The end of the Oura sign-in: check the state, swap the code for tokens, then pull the last 90 nights. */
export async function finishConnect(req: VercelRequest, code: unknown, state: unknown) {
  const { rows } = await q<{ value: { state: string; at: number } }>("SELECT value FROM settings WHERE key='oura_state'");
  const saved = rows[0]?.value;
  await q("DELETE FROM settings WHERE key='oura_state'");
  if (!saved || typeof state !== "string" || state !== saved.state || Date.now() - saved.at > 15 * 60_000) {
    throw new HttpError(400, "That Oura sign-in link expired. Try Connect again.");
  }
  if (typeof code !== "string" || !code) throw new HttpError(400, "Oura didn't send a sign-in code.");
  const t = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: redirectUri(req) });
  console.log(`Oura connected; granted scopes: ${t.scopes ?? "(not stated)"}`);
  await store({ scopes: SCOPES, ...t, connectedAt: new Date().toISOString(), lastSync: null, lastError: null, refused: [], filled: [] });
  await syncOura(90);
}

export async function disconnectOura() {
  await q("DELETE FROM settings WHERE key IN ('oura','oura_state')");
}

/** Oura refresh tokens work once, so the new pair is saved straight away. */
async function freshAccess(t: Tokens): Promise<Tokens> {
  if (t.expiresAt - Date.now() > 5 * 60_000) return t;
  const next = { ...t, ...(await tokenRequest({ grant_type: "refresh_token", refresh_token: t.refresh })) };
  await store(next);
  return next;
}

async function get<T>(access: string, path: string, start: string, end: string): Promise<T[]> {
  const out: T[] = [];
  let next: string | null = null;
  for (let page = 0; page < 10; page++) {
    const u = new URL(`${API}/${path}`);
    u.searchParams.set("start_date", start);
    u.searchParams.set("end_date", end);
    if (next) u.searchParams.set("next_token", next);
    const res = await fetch(u, { headers: { Authorization: `Bearer ${access}` } });
    if (res.status === 401) throw new HttpError(409, "Oura signed Bloom out. Connect again in Settings.");
    if (!res.ok) throw new HttpError(502, `Oura returned ${res.status} for ${path}.`);
    const data = (await res.json()) as { data: T[]; next_token?: string | null };
    out.push(...data.data);
    next = data.next_token ?? null;
    if (!next) break;
  }
  return out;
}

interface Readiness { day: string; temperature_deviation: number | null }
interface Activity {
  day: string; steps: number | null; active_calories: number | null; target_calories?: number | null;
  /** Seconds of medium and high activity: Oura's all-day movement, walks it never filed as workouts included. */
  medium_activity_time?: number | null; high_activity_time?: number | null;
  /** One character per 5 minutes from Oura's day start (4am), up to the ring's last sync. */
  class_5_min?: string | null;
}
interface DailySleep { day: string; score: number | null }
interface OuraWorkout {
  id: string; day: string; activity: string | null; label?: string | null; calories: number | null;
  start_datetime: string | null; end_datetime: string | null;
}

/**
 * How far into the day Oura's count reaches, as a clock hour (e.g. 15.5): its day starts at 4am and
 * class_5_min has one entry per 5 minutes up to the ring's last sync. Null when Oura didn't say.
 */
export function activeThroughHour(a: Pick<Activity, "class_5_min">): number | null {
  const n = a.class_5_min?.length ?? 0;
  return n > 0 ? Math.round((4 + (n * 5) / 60) * 100) / 100 : null;
}

/** Oura's medium + high activity for a day, in minutes; null when Oura didn't say. */
export function activeMinutes(a: Pick<Activity, "medium_activity_time" | "high_activity_time">): number | null {
  const m = a.medium_activity_time, h = a.high_activity_time;
  if (m == null && h == null) return null;
  return Math.round(((m ?? 0) + (h ?? 0)) / 60);
}

/** An Oura workout as a Bloom workout (type from the activity name, minutes from start and end). */
export function fromOuraWorkout(w: OuraWorkout): Workout {
  const start = w.start_datetime ? Date.parse(w.start_datetime) : NaN;
  const end = w.end_datetime ? Date.parse(w.end_datetime) : NaN;
  const minutes = Number.isFinite(start) && Number.isFinite(end) && end > start ? Math.round((end - start) / 60_000) : null;
  return {
    date: w.day,
    // Oura's activity name ("walking", "stairExercise") says what it was; a label she typed is the fallback.
    type: classifyActivity(w.activity) !== "other" ? classifyActivity(w.activity) : classifyActivity(w.label),
    minutes,
    kcal: typeof w.calories === "number" ? Math.round(w.calories) : null,
    startAt: Number.isFinite(start) ? new Date(start).toISOString() : null,
    label: (w.label || w.activity || "").slice(0, 60) || null,
    source: "oura",
    externalId: `oura:${w.id}`,
  };
}
/** A workout Oura files under meditation, breathwork or mindfulness, as a Meditation label with its minutes. */
export function ouraMeditation(w: OuraWorkout): Tag | null {
  if (!/medit|mindful|breath/i.test(`${w.activity ?? ""} ${w.label ?? ""}`)) return null;
  const x = fromOuraWorkout(w);
  return { date: x.date, at: x.startAt ?? null, name: "Meditation", amount: x.minutes, source: "oura", externalId: `oura:session:${w.id}` };
}
interface OuraSession { id: string; day: string; type: string | null; start_datetime: string | null; end_datetime: string | null }

/** An Oura meditation, breathing or relaxation session as a Meditation tag (naps as Nap); null for the rest. */
export function fromOuraSession(x: OuraSession): Tag | null {
  const name = x.type === "meditation" || x.type === "breathing" || x.type === "relaxation" ? "Meditation" : x.type === "nap" ? "Nap" : null;
  if (!name || !x.day) return null;
  const start = x.start_datetime ? Date.parse(x.start_datetime) : NaN;
  const end = x.end_datetime ? Date.parse(x.end_datetime) : NaN;
  const minutes = Number.isFinite(start) && Number.isFinite(end) && end > start ? Math.max(1, Math.round((end - start) / 60_000)) : null;
  return { date: x.day, at: Number.isFinite(start) ? new Date(start).toISOString() : null, name, amount: minutes, source: "oura", externalId: `oura:session:${x.id}` };
}
interface OuraTag { id: string; tag_type_code: string | null; start_time: string | null; start_day: string; comment?: string | null; custom_name?: string | null }
interface DailyStress { day: string; stress_high: number | null; recovery_high: number | null; day_summary: string | null }
interface Resilience { day: string; level: string | null }
interface CardioAge { day: string; vascular_age: number | null }
interface Vo2 { day: string; vo2_max: number | null }

/** A tag she added in the Oura app, as a Bloom label (Alcohol, Late meal, her own custom names). */
export function fromOuraTag(x: OuraTag): Tag | null {
  const name = ouraTagName(x.tag_type_code, x.custom_name ?? x.comment);
  if (!name || !x.start_day) return null;
  const at = x.start_time && !Number.isNaN(Date.parse(x.start_time)) ? new Date(x.start_time).toISOString() : null;
  return { date: x.start_day, at, name, amount: null, source: "oura", externalId: `oura:tag:${x.id}` };
}

interface Sleep {
  day: string; type: string; lowest_heart_rate: number | null; average_hrv: number | null; total_sleep_duration: number | null;
  average_breath?: number | null; average_heart_rate?: number | null;
}

/** One row per night from Oura's readiness (temperature) and sleep (heart rate, HRV, breathing rate) data. */
export function mergeNights(readiness: Readiness[], sleep: Sleep[]) {
  type Night = { date: string; tempDev: number | null; rhr: number | null; hrv: number | null; respRate: number | null; avgHr: number | null };
  const nights = new Map<string, Night>();
  const row = (day: string) => nights.get(day) ?? nights.set(day, { date: day, tempDev: null, rhr: null, hrv: null, respRate: null, avgHr: null }).get(day)!;
  for (const r of readiness) if (typeof r.temperature_deviation === "number") row(r.day).tempDev = Math.round(r.temperature_deviation * 100) / 100;
  // A day can have naps too; the main sleep is the longest "long_sleep".
  const score = (s: Sleep) => (s.type === "long_sleep" ? 1e9 : 0) + (s.total_sleep_duration ?? 0);
  const main = new Map<string, Sleep>();
  for (const s of sleep) {
    const cur = main.get(s.day);
    if (!cur || score(s) > score(cur)) main.set(s.day, s);
  }
  for (const s of main.values()) {
    const r = row(s.day);
    r.rhr = s.lowest_heart_rate ?? null;
    r.hrv = s.average_hrv ?? null;
    r.respRate = typeof s.average_breath === "number" ? Math.round(s.average_breath * 10) / 10 : null;
    r.avgHr = typeof s.average_heart_rate === "number" ? Math.round(s.average_heart_rate * 10) / 10 : null;
  }
  return [...nights.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Pull the last `days` nights and save them. Only one sync runs at a time: Oura refresh tokens
 * work once, so two at once could sign Bloom out. Returns how many nights were saved, or null
 * when not connected or another sync is running.
 */
export async function syncOura(days = 10): Promise<number | null> {
  const t0 = await load();
  if (!t0 || !ouraConfigured()) return null;
  const client = await getPool().connect();
  try {
    const { rows } = await client.query<{ ok: boolean }>("SELECT pg_try_advisory_lock(727275) AS ok");
    if (!rows[0].ok) return null;
    try {
      const t = await freshAccess((await load()) ?? t0);
      const end = new Date().toISOString().slice(0, 10);
      const start = addDays(end, -days);
      // Breathing rate and average heart rate were added later: re-read the last 120 nights once, so the
      // breathing chart has a pre-pregnancy average straight away.
      const nightsFrom = (t.filled ?? []).includes("nights3") ? start : addDays(end, -Math.max(days, 120));
      // Oura's end_date is exclusive for some collections; ask for one extra day.
      const [readiness, sleep] = await Promise.all([
        get<Readiness>(t.access, "daily_readiness", nightsFrom, addDays(end, 1)),
        get<Sleep>(t.access, "sleep", nightsFrom, addDays(end, 1)),
      ]);
      const nights = mergeNights(readiness, sleep);
      for (const n of nights) {
        await q(
          `INSERT INTO wearable_days (date, temp_dev, rhr, hrv, resp_rate, avg_hr, source, updated_at) VALUES ($1,$2,$3,$4,$5,$6,'oura',now())
           ON CONFLICT (date) DO UPDATE SET temp_dev=$2, rhr=$3, hrv=$4, resp_rate=$5, avg_hr=$6, updated_at=now()`,
          [n.date, n.tempDev, n.rhr, n.hrv, n.respRate, n.avgHr],
        );
      }
      // Daily activity and sleep score, workouts and sessions, each on its own: the nights above worked, so a
      // refusal here (401) is a permission she left unticked on Oura's screen, not a sign-out. Note it, so
      // Settings can say which, and keep going with the rest.
      const refused = new Set(t.refused ?? []);
      const filled = new Set(t.filled ?? []);
      filled.add("nights3");
      const counts: Record<string, number> = { nights: nights.length };
      const part = async (name: string, fn: () => Promise<void>) => {
        try {
          await fn();
          refused.delete(name);
          filled.add(name);
        } catch (e) {
          if (e instanceof HttpError && e.status === 409) refused.add(name);
          console.error(`Oura ${name} skipped: ${(e as Error).message}`);
        }
      };
      // A part's first good sync (new, or back after a refusal) reaches back 90 days so nothing is missed.
      const from = (name: string) => (filled.has(name) ? start : addDays(end, -Math.max(days, 90)));
      await part("daily_activity", async () => {
        const [activity, dailySleep] = await Promise.all([
          get<Activity>(t.access, "daily_activity", from("daily_activity"), addDays(end, 1)),
          get<DailySleep>(t.access, "daily_sleep", from("daily_activity"), addDays(end, 1)),
        ]);
        const byDay = new Map<string, { steps: number | null; kcal: number | null; score: number | null; goal: number | null; min: number | null; through: number | null }>();
        const day = (d: string) => byDay.get(d) ?? byDay.set(d, { steps: null, kcal: null, score: null, goal: null, min: null, through: null }).get(d)!;
        // Her Oura move goal (active calories) rides along with each day's activity.
        for (const a of activity) Object.assign(day(a.day), { steps: a.steps ?? null, kcal: a.active_calories ?? null, goal: a.target_calories ?? null, min: activeMinutes(a), through: activeThroughHour(a) });
        for (const z of dailySleep) day(z.day).score = z.score ?? null;
        counts.activityDays = activity.length;
        for (const [d, v] of byDay) {
          await q(
            `INSERT INTO wearable_days (date, steps, active_kcal, sleep_score, active_target_kcal, active_min, active_through_hour, source, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,'oura',now())
             ON CONFLICT (date) DO UPDATE SET steps=COALESCE($2, wearable_days.steps), active_kcal=COALESCE($3, wearable_days.active_kcal),
               active_min=COALESCE($6, wearable_days.active_min), active_through_hour=COALESCE($7, wearable_days.active_through_hour),
               active_target_kcal=COALESCE($5, wearable_days.active_target_kcal),
               sleep_score=COALESCE($4, wearable_days.sleep_score), updated_at=now()`,
            [d, v.steps, v.kcal, v.score, v.goal, v.min, v.through],
          );
        }
      });
      // Breathing rate for the last 3 years, read once so Ask can answer about any month. It fills only that
      // column, and only where it's empty. 90 days at a time, since each night's sleep record is large.
      if (!filled.has("breathing_history")) {
        await part("breathing_history", async () => {
          const chunks = Array.from({ length: 12 }, (_, i) => [addDays(end, -90 * (i + 1)), addDays(end, -90 * i + 1)]);
          for (let i = 0; i < chunks.length; i += 4) {
            const sleeps = await Promise.all(chunks.slice(i, i + 4).map(([a, b]) => get<Sleep>(t.access, "sleep", a, b)));
            const rows = mergeNights([], sleeps.flat()).filter((n) => n.respRate != null);
            if (!rows.length) continue;
            await q(
              `INSERT INTO wearable_days (date, resp_rate, source, updated_at)
               SELECT d, r, 'oura', now() FROM unnest($1::date[], $2::numeric[]) AS x(d, r)
               ON CONFLICT (date) DO UPDATE SET resp_rate=COALESCE(wearable_days.resp_rate, EXCLUDED.resp_rate)`,
              [rows.map((n) => n.date), rows.map((n) => n.respRate)],
            );
          }
        });
      }
      if (granted(t, "workout")) {
        await part("workout", async () => {
          const list = await get<OuraWorkout>(t.access, "workout", filled.has("workout2") ? start : from("workout2"), addDays(end, 1));
          counts.workouts = list.length;
          const seen: Record<string, number> = {};
          for (const w of list) {
            const key = `${w.activity ?? "-"}${w.label ? `/${w.label}` : ""}`;
            seen[key] = (seen[key] ?? 0) + 1;
            // A meditation Oura filed as a workout is a Meditation label, not a workout.
            const calm = ouraMeditation(w);
            if (calm) {
              await saveTag(calm);
              await q("DELETE FROM workouts WHERE external_id=$1", [`oura:${w.id}`]);
            } else await saveWorkout(fromOuraWorkout(w));
          }
          console.log(`Oura workouts by activity: ${JSON.stringify(seen)}`);
          // Workouts are read by Oura's activity name now: re-read the last 90 days once so older ones are retyped.
          filled.add("workout2");
        });
      }
      if (granted(t, "session")) {
        await part("session", async () => {
          const list = await get<OuraSession>(t.access, "session", from("session"), addDays(end, 1));
          counts.sessions = list.length;
          for (const x of list) {
            const tag = fromOuraSession(x);
            if (tag) await saveTag(tag);
          }
        });
      }
      if (granted(t, "tag")) {
        await part("tag", async () => {
          const list = await get<OuraTag>(t.access, "enhanced_tag", from("tag"), addDays(end, 1));
          counts.tags = list.length;
          const codes: Record<string, number> = {};
          for (const x of list) codes[x.tag_type_code ?? "-"] = (codes[x.tag_type_code ?? "-"] ?? 0) + 1;
          console.log(`Oura tags by code: ${JSON.stringify(codes)}`);
          for (const x of list) {
            const tag = fromOuraTag(x);
            if (tag) await saveTag(tag);
          }
        });
      }
      // Stress, resilience and heart health: one row per day in wearable_days, each column filled when Oura has it.
      const put = (col: string, rows: { day: string; v: unknown }[]) =>
        Promise.all(rows.filter((r) => r.v != null).map((r) => q(
          `INSERT INTO wearable_days (date, ${col}, source, updated_at) VALUES ($1, $2, 'oura', now())
           ON CONFLICT (date) DO UPDATE SET ${col}=$2, updated_at=now()`, [r.day, r.v])));
      if (granted(t, "stress")) {
        await part("stress", async () => {
          const [stress, resilience] = await Promise.all([
            get<DailyStress>(t.access, "daily_stress", from("stress"), addDays(end, 1)),
            get<Resilience>(t.access, "daily_resilience", from("stress"), addDays(end, 1)),
          ]);
          counts.stressDays = stress.length;
          // Oura gives seconds; Bloom keeps minutes.
          await put("stress_high_min", stress.map((x) => ({ day: x.day, v: x.stress_high == null ? null : Math.round(x.stress_high / 60) })));
          await put("recovery_high_min", stress.map((x) => ({ day: x.day, v: x.recovery_high == null ? null : Math.round(x.recovery_high / 60) })));
          await put("stress_summary", stress.map((x) => ({ day: x.day, v: x.day_summary?.slice(0, 20) ?? null })));
          await put("resilience", resilience.map((x) => ({ day: x.day, v: x.level?.slice(0, 20) ?? null })));
        });
      }
      if (granted(t, "heart_health")) {
        await part("heart_health", async () => {
          const [cardio, vo2] = await Promise.all([
            get<CardioAge>(t.access, "daily_cardiovascular_age", from("heart_health"), addDays(end, 1)),
            get<Vo2>(t.access, "vO2_max", from("heart_health"), addDays(end, 1)),
          ]);
          counts.heartDays = cardio.length + vo2.length;
          await put("vascular_age", cardio.map((x) => ({ day: x.day, v: x.vascular_age })));
          await put("vo2_max", vo2.map((x) => ({ day: x.day, v: x.vo2_max })));
        });
      }
      console.log(`Oura sync: ${JSON.stringify(counts)}; refused: ${[...refused].join(",") || "none"}; scopes: ${t.scopes ?? "(none)"}`);
      await store({ ...((await load()) ?? t), refused: [...refused], filled: [...filled], counts, lastSync: new Date().toISOString(), lastError: null });
      return nights.length;
    } catch (e) {
      const cur = await load();
      if (cur) await store({ ...cur, lastError: (e as Error).message.slice(0, 200) });
      throw e;
    } finally {
      await client.query("SELECT pg_advisory_unlock(727275)");
    }
  } finally {
    client.release();
  }
}
