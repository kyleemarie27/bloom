import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Oura's consent screen lets her untick a box. A sign-in that can read nights but not workouts
 * must keep syncing everything else, and say which part Oura is refusing, instead of quietly
 * skipping workouts on every sync.
 */
let stored: any = null;
const saved: any[] = [];
const wearableWrites: string[] = [];

vi.mock("../api/_lib/db", () => {
  class HttpError extends Error {
    constructor(public status: number, message: string) {
      super(message);
    }
  }
  return {
    HttpError,
    getPool: () => ({ connect: async () => ({ query: async () => ({ rows: [{ ok: true }] }), release() {} }) }),
    q: async (text: string, p: any[] = []) => {
      if (text.includes("SELECT value FROM settings WHERE key='oura'")) return { rows: stored ? [{ value: structuredClone(stored) }] : [] };
      if (text.includes("INSERT INTO settings") && text.includes("'oura'")) stored = JSON.parse(p[0]);
      if (text.includes("INSERT INTO wearable_days")) wearableWrites.push(text.includes("steps") ? "activity" : "night");
      return { rows: [] };
    },
  };
});
vi.mock("../api/_lib/body", () => ({ saveWorkout: async (w: unknown) => saved.push(w) }));
vi.mock("../api/_lib/tags", () => ({ saveTag: async () => {} }));

let refuse = new Set<string>();
const asked: { path: string; start: string }[] = [];
vi.stubGlobal("fetch", async (u: URL) => {
  const path = u.pathname.split("/").pop()!;
  asked.push({ path, start: u.searchParams.get("start_date")! });
  if (refuse.has(path)) return new Response("", { status: 401 });
  const data =
    path === "daily_readiness" ? [{ day: "2026-12-06", temperature_deviation: 0.1 }]
    : path === "daily_activity" ? [{ day: "2026-12-06", steps: 8000, active_calories: 400, target_calories: 500 }]
    : path === "workout" ? [{ id: "w1", day: "2026-12-06", activity: "walking", calories: 90, start_datetime: "2026-12-06T08:00:00-08:00", end_datetime: "2026-12-06T08:20:00-08:00" }]
    : [];
  return new Response(JSON.stringify({ data }), { status: 200 });
});

beforeEach(() => {
  process.env.OURA_CLIENT_ID = "id";
  process.env.OURA_CLIENT_SECRET = "secret";
  stored = { access: "a", refresh: "r", expiresAt: Date.now() + 86_400_000, connectedAt: "2026-12-01", scopes: "daily personal workout session" };
  saved.length = 0;
  wearableWrites.length = 0;
  asked.length = 0;
});

describe("Oura sync when one permission is unticked", () => {
  it("keeps the nights and activity, and names what Oura refused", async () => {
    const { syncOura, ouraStatus } = await import("../api/_lib/oura");
    refuse = new Set(["workout"]);
    expect(await syncOura(10)).toBe(1);
    expect(wearableWrites).toContain("activity");
    expect(stored.refused).toEqual(["workout"]);
    expect(stored.lastError).toBeNull();
    const status = await ouraStatus({ headers: { host: "bloom.test" } } as any);
    expect(status.workouts).toBe(false);
    expect(status.refused).toEqual(["workout"]);
  });

  it("brings the missed workouts in once Oura shares them again, reaching back 90 days", async () => {
    const { syncOura } = await import("../api/_lib/oura");
    stored.refused = ["workout"];
    refuse = new Set();
    await syncOura(10);
    expect(saved).toHaveLength(1);
    expect(stored.refused).toEqual([]);
    const w = asked.find((a) => a.path === "workout")!;
    const r = asked.find((a) => a.path === "daily_readiness")!;
    expect(Date.parse(r.start) - Date.parse(w.start)).toBe(80 * 86_400_000);
  });
});
