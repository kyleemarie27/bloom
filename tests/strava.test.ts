import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Strava brings in Ladder's sessions (Oura imports them but doesn't share them). Workouts are private
 * (CLAUDE.md rule 4): the partner's login can't connect, sync or see the Strava status.
 */
let role: "me" | "partner" = "me";
let stored: any = null;
const saved: any[] = [];
const asked: URL[] = [];

vi.mock("../api/_lib/db", () => {
  class HttpError extends Error {
    constructor(public status: number, message: string) {
      super(message);
    }
  }
  return {
    HttpError,
    q: async (text: string, p: any[] = []) => {
      if (text.includes("UPDATE sessions")) return { rows: [{ id_hash: "h", role }] };
      if (text.includes("SELECT value FROM settings WHERE key='strava'")) return { rows: stored ? [{ value: structuredClone(stored) }] : [] };
      if (text.includes("INSERT INTO settings") && text.includes("'strava'")) stored = JSON.parse(p[0]);
      return { rows: [] };
    },
  };
});
vi.mock("../api/_lib/body", async (orig) => ({ ...(await orig<any>()), saveWorkout: async (w: unknown) => { saved.push(w); return { workout: w, merged: false }; } }));
vi.mock("../api/_lib/oura", () => ({
  ouraStatus: async () => ({ configured: false, connected: false }),
  authorizeUrl: async () => "", disconnectOura: async () => {}, finishConnect: async () => {}, syncOura: async () => 0,
}));

vi.stubGlobal("fetch", async (u: URL) => {
  asked.push(new URL(u));
  return new Response(JSON.stringify([
    { id: 11, name: "Ladder: Upper Body", sport_type: "WeightTraining", start_date: "2026-12-07T15:00:00Z", start_date_local: "2026-12-07T07:00:00Z", elapsed_time: 2700 },
    { id: 12, name: "Afternoon Walk", sport_type: "Walk", start_date: "2026-12-07T22:00:00Z", start_date_local: "2026-12-07T14:00:00Z", elapsed_time: 1800 },
  ]), { status: 200 });
});

beforeEach(() => {
  process.env.STRAVA_CLIENT_ID = "id";
  process.env.STRAVA_CLIENT_SECRET = "secret";
  stored = { access: "a", refresh: "r", expiresAt: Date.now() + 3_600_000, connectedAt: "2026-12-08", filled: false };
  saved.length = 0;
  asked.length = 0;
  role = "me";
});

describe("Strava activities", () => {
  it("become workouts on her own day, with Ladder as strength", async () => {
    const { fromStravaActivity } = await import("../api/_lib/strava");
    expect(fromStravaActivity({ id: 1, name: "Ladder: Lower Body", sport_type: "WeightTraining", start_date: "2026-12-08T04:30:00Z", start_date_local: "2026-12-07T20:30:00Z", elapsed_time: 2400 }))
      .toMatchObject({ date: "2026-12-07", type: "strength", minutes: 40, startAt: "2026-12-08T04:30:00.000Z", source: "strava", externalId: "strava:1" });
    expect(fromStravaActivity({ id: 2, name: "Ladder", sport_type: "Workout", start_date_local: "2026-12-07T07:00:00Z" })!.type).toBe("strength");
    expect(fromStravaActivity({ id: 3, name: "Stairs", sport_type: "StairStepper", start_date_local: "2026-12-07T07:00:00Z" })!.type).toBe("cardio");
    expect(fromStravaActivity({ id: 4, name: "Walk", sport_type: "Walk", start_date_local: "2026-12-07T07:00:00Z" })!.type).toBe("walk");
  });

  it("are pulled 90 days back the first time, then 10", async () => {
    const { syncStrava } = await import("../api/_lib/strava");
    expect(await syncStrava()).toBe(2);
    expect(saved.map((w) => w.type)).toEqual(["strength", "walk"]);
    const first = Number(asked[0].searchParams.get("after"));
    expect(stored).toMatchObject({ filled: true, counts: { activities: 2, workouts: 2 }, lastError: null });
    asked.length = 0;
    await syncStrava();
    const next = Number(asked[0].searchParams.get("after"));
    expect(Math.round((next - first) / 86_400)).toBe(80);
  });
});

function call(query: Record<string, string>, method = "GET") {
  const req = { method, query, headers: { cookie: "bloom_session=abcdefghijklmnopqrstuvwxyz" }, url: "/api/logs" };
  const out: { status: number; body: any } = { status: 0, body: null };
  const res: any = {
    headersSent: false, statusCode: 200, setHeader() {}, end() { res.headersSent = true; },
    status(c: number) { out.status = c; return res; },
    json(b: unknown) { out.body = b; res.headersSent = true; return res; },
  };
  return import("../api/logs").then(({ default: h }) => Promise.resolve(h(req as any, res)).then(() => out));
}

describe("Strava and the partner's login", () => {
  it("can't connect or sync, and never sees the status", async () => {
    role = "partner";
    expect((await call({ strava: "sync" }, "POST")).status).toBe(403);
    expect((await call({ strava: "connect" })).status).toBe(403);
    const logs = await call({});
    expect(logs.body.strava).toBeUndefined();
    role = "me";
    expect((await call({})).body.strava).toMatchObject({ configured: true, connected: true });
  });
});
