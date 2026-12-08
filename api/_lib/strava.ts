import { randomBytes } from "node:crypto";
import type { VercelRequest } from "@vercel/node";
import { classifyActivity, type Workout } from "../../shared/workouts.js";
import { HttpError, q } from "./db.js";
import { saveWorkout } from "./body.js";

/**
 * Strava, for workouts other apps save to Apple Health (Ladder above all). Oura imports those for its
 * own app but leaves them out of what it shares, and an iPhone Shortcut can't read workouts; Strava's
 * iPhone app copies them from Apple Health and lets Bloom read them back. Only activities are read
 * (scope activity:read_all); tokens stay in her own database, like Oura's.
 */
const AUTHORIZE = "https://www.strava.com/oauth/authorize";
const TOKEN = "https://www.strava.com/oauth/token";
const API = "https://www.strava.com/api/v3";

interface Tokens {
  access: string;
  refresh: string;
  /** ms since epoch */
  expiresAt: number;
  connectedAt: string;
  lastSync?: string | null;
  lastError?: string | null;
  /** How many activities the last sync got back from Strava, and how many it saved as workouts. */
  counts?: { activities: number; workouts: number } | null;
  /** Set after the first 90-day pull; later syncs read the last 10 days. */
  filled?: boolean;
}

export interface StravaStatus {
  /** STRAVA_CLIENT_ID and STRAVA_CLIENT_SECRET are set. */
  configured: boolean;
  connected: boolean;
  lastSync: string | null;
  lastError: string | null;
  counts: { activities: number; workouts: number } | null;
  /** The domain to enter as Strava's "Authorization Callback Domain". */
  callbackDomain: string;
}

export const stravaConfigured = () => !!(process.env.STRAVA_CLIENT_ID && process.env.STRAVA_CLIENT_SECRET);

function host(req: VercelRequest) {
  return (req.headers["x-forwarded-host"] as string | undefined) ?? req.headers.host ?? "localhost:5173";
}
function redirectUri(req: VercelRequest) {
  const h = host(req);
  return `${/^localhost|^127\./.test(h) ? "http" : "https"}://${h}/api/strava/callback`;
}

async function load(): Promise<Tokens | null> {
  const { rows } = await q<{ value: Tokens }>("SELECT value FROM settings WHERE key='strava'");
  return rows[0]?.value ?? null;
}
async function store(t: Tokens) {
  await q("INSERT INTO settings (key, value) VALUES ('strava', $1) ON CONFLICT (key) DO UPDATE SET value=$1", [JSON.stringify(t)]);
}

export async function stravaStatus(req: VercelRequest): Promise<StravaStatus> {
  const t = await load();
  return {
    configured: stravaConfigured(),
    connected: !!t,
    lastSync: t?.lastSync ?? null,
    lastError: t?.lastError ?? null,
    counts: t?.counts ?? null,
    callbackDomain: host(req).replace(/:\d+$/, ""),
  };
}

export async function stravaAuthorizeUrl(req: VercelRequest): Promise<string> {
  if (!stravaConfigured()) throw new HttpError(400, "Add STRAVA_CLIENT_ID and STRAVA_CLIENT_SECRET in Vercel first.");
  const state = randomBytes(24).toString("base64url");
  await q("INSERT INTO settings (key, value) VALUES ('strava_state', $1) ON CONFLICT (key) DO UPDATE SET value=$1", [JSON.stringify({ state, at: Date.now() })]);
  const u = new URL(AUTHORIZE);
  u.searchParams.set("client_id", process.env.STRAVA_CLIENT_ID!);
  u.searchParams.set("redirect_uri", redirectUri(req));
  u.searchParams.set("response_type", "code");
  u.searchParams.set("approval_prompt", "auto");
  u.searchParams.set("scope", "activity:read_all");
  u.searchParams.set("state", state);
  return u.toString();
}

async function tokenRequest(body: Record<string, string>): Promise<Pick<Tokens, "access" | "refresh" | "expiresAt">> {
  const res = await fetch(TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ ...body, client_id: process.env.STRAVA_CLIENT_ID!, client_secret: process.env.STRAVA_CLIENT_SECRET! }),
  });
  const data = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_at?: number; message?: string };
  if (!res.ok || !data.access_token || !data.refresh_token) throw new HttpError(502, `Strava didn't accept the sign-in (${data.message ?? res.status}).`);
  return { access: data.access_token, refresh: data.refresh_token, expiresAt: (data.expires_at ?? Date.now() / 1000 + 6 * 3600) * 1000 };
}

/** Back from Strava's sign-in: check the state and the granted scope, save the tokens, pull 90 days. */
export async function finishStravaConnect(code: unknown, state: unknown, scope: unknown) {
  const { rows } = await q<{ value: { state: string; at: number } }>("SELECT value FROM settings WHERE key='strava_state'");
  const saved = rows[0]?.value;
  await q("DELETE FROM settings WHERE key='strava_state'");
  if (!saved || typeof state !== "string" || state !== saved.state || Date.now() - saved.at > 15 * 60_000) {
    throw new HttpError(400, "That Strava sign-in link expired. Try Connect again.");
  }
  if (typeof code !== "string" || !code) throw new HttpError(400, "Strava didn't send a sign-in code.");
  // Strava's screen has a box for private activities; Ladder's copies are often private, so Bloom needs it.
  if (typeof scope === "string" && !scope.split(",").includes("activity:read_all")) {
    throw new HttpError(400, "Leave “View data about your private activities” ticked on Strava's screen, then Connect again.");
  }
  const t = await tokenRequest({ grant_type: "authorization_code", code });
  await store({ ...t, connectedAt: new Date().toISOString(), lastSync: null, lastError: null, counts: null, filled: false });
  await syncStrava();
}

export async function disconnectStrava() {
  await q("DELETE FROM settings WHERE key IN ('strava','strava_state')");
}

async function freshAccess(t: Tokens): Promise<Tokens> {
  if (t.expiresAt - Date.now() > 5 * 60_000) return t;
  const next = { ...t, ...(await tokenRequest({ grant_type: "refresh_token", refresh_token: t.refresh })) };
  await store(next);
  return next;
}

export interface StravaActivity {
  id: number | string;
  name?: string | null;
  sport_type?: string | null;
  type?: string | null;
  /** UTC. */
  start_date?: string | null;
  /** Her local clock time, written with a misleading "Z". */
  start_date_local?: string | null;
  elapsed_time?: number | null;
  calories?: number | null;
}

/**
 * A Strava activity as a Bloom workout. The type comes from Strava's sport ("WeightTraining", "Walk",
 * "StairStepper"), and a vague one ("Workout") falls back to its name ("Ladder: Upper Body").
 */
export function fromStravaActivity(a: StravaActivity): Workout | null {
  const local = a.start_date_local ?? a.start_date;
  if (!local || !/^\d{4}-\d{2}-\d{2}/.test(local)) return null;
  const sport = a.sport_type || a.type || "";
  const bySport = classifyActivity(sport);
  const byName = classifyActivity(a.name);
  const type = bySport !== "other" ? bySport : byName !== "other" ? byName : /ladder/i.test(a.name ?? "") ? "strength" : "other";
  const start = a.start_date ? Date.parse(a.start_date) : NaN;
  return {
    date: local.slice(0, 10),
    type,
    minutes: typeof a.elapsed_time === "number" && a.elapsed_time > 0 ? Math.max(1, Math.round(a.elapsed_time / 60)) : null,
    kcal: typeof a.calories === "number" && a.calories > 0 ? Math.round(a.calories) : null,
    startAt: Number.isFinite(start) ? new Date(start).toISOString() : null,
    label: (a.name || sport || "").slice(0, 60) || null,
    source: "strava",
    externalId: `strava:${a.id}`,
  };
}

let running = false;

/** Pull recent activities (90 days the first time, then 10) and save them as workouts. */
export async function syncStrava(): Promise<number | null> {
  const t0 = await load();
  if (!t0 || !stravaConfigured() || running) return null;
  running = true;
  try {
    const t = await freshAccess(t0);
    const after = Math.floor((Date.now() - (t.filled ? 10 : 90) * 86_400_000) / 1000);
    const list: StravaActivity[] = [];
    for (let page = 1; page <= 5; page++) {
      const u = new URL(`${API}/athlete/activities`);
      u.searchParams.set("after", String(after));
      u.searchParams.set("per_page", "100");
      u.searchParams.set("page", String(page));
      const res = await fetch(u, { headers: { Authorization: `Bearer ${t.access}` } });
      if (res.status === 401) throw new HttpError(409, "Strava signed Bloom out. Connect again in Settings.");
      if (!res.ok) throw new HttpError(502, `Strava returned ${res.status}.`);
      const batch = (await res.json()) as StravaActivity[];
      list.push(...batch);
      if (batch.length < 100) break;
    }
    let workouts = 0;
    const kinds: Record<string, number> = {};
    for (const a of list) {
      const w = fromStravaActivity(a);
      if (!w) continue;
      kinds[`${a.sport_type ?? a.type ?? "-"}→${w.type}`] = (kinds[`${a.sport_type ?? a.type ?? "-"}→${w.type}`] ?? 0) + 1;
      await saveWorkout(w);
      workouts++;
    }
    console.log(`Strava sync: ${list.length} activities, ${workouts} saved; by sport: ${JSON.stringify(kinds)}`);
    await store({ ...((await load()) ?? t), filled: true, counts: { activities: list.length, workouts }, lastSync: new Date().toISOString(), lastError: null });
    return workouts;
  } catch (e) {
    const cur = await load();
    if (cur) await store({ ...cur, lastError: (e as Error).message });
    throw e;
  } finally {
    running = false;
  }
}
