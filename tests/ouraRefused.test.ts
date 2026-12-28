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
    // Nights already had their one-time 120-night re-read (breathing rate, average heart rate).
    stored.filled = [...(stored.filled ?? []), "nights3"];
    refuse = new Set();
    await syncOura(10);
    expect(saved).toHaveLength(1);
    expect(stored.refused).toEqual([]);
    const w = asked.find((a) => a.path === "workout")!;
    const r = asked.find((a) => a.path === "daily_readiness")!;
    expect(Date.parse(r.start) - Date.parse(w.start)).toBe(80 * 86_400_000);
  });
});

describe("breathing rate history", () => {
  it("is read back 3 years once, then left alone", async () => {
    const { syncOura } = await import("../api/_lib/oura");
    refuse = new Set();
    await syncOura(10);
    const sleeps = asked.filter((a) => a.path === "sleep").map((a) => a.start).sort();
    expect((Date.now() - Date.parse(sleeps[0])) / 86_400_000).toBeGreaterThan(1078);
    expect(stored.filled).toContain("breathing_history");
    asked.length = 0;
    await syncOura(10);
    expect(asked.filter((a) => a.path === "sleep")).toHaveLength(1);
  });
});

describe("Oura tags", () => {
  it("land on her labels", async () => {
    const { ouraTagName } = await import("../shared/tags");
    expect(ouraTagName("tag_generic_alcohol")).toBe("Alcohol");
    expect(ouraTagName("tag_generic_late_meal")).toBe("Late meal");
    expect(ouraTagName("tag_generic_sauna")).toBe("Sauna");
    expect(ouraTagName("tag_generic_sickness")).toBe("Sick");
    expect(ouraTagName("tag_generic_nocaffeine")).toBe("No caffeine");
    expect(ouraTagName("custom", "cold plunge")).toBe("Cold plunge");
    expect(ouraTagName("custom", "")).toBe("");
  });
  it("become a dated label with Oura's id, so a resync stores it once", async () => {
    const { fromOuraTag } = await import("../api/_lib/oura");
    expect(fromOuraTag({ id: "t1", tag_type_code: "tag_generic_alcohol", start_time: "2026-12-05T19:30:00-08:00", start_day: "2026-12-05" }))
      .toEqual({ date: "2026-12-05", at: "2026-12-06T03:30:00.000Z", name: "Alcohol", amount: null, source: "oura", externalId: "oura:tag:t1" });
  });
});

describe("a new sign-in", () => {
  it("asks for no scopes in particular, so Oura grants whatever her app allows", async () => {
    const { authorizeUrl } = await import("../api/_lib/oura");
    const u = new URL(await authorizeUrl({ headers: { host: "bloom.test" } } as any));
    expect(u.searchParams.has("scope")).toBe(false);
  });
  it("tries tags, stress and heart health, and notes any Oura refuses", async () => {
    const { syncOura } = await import("../api/_lib/oura");
    stored.scopes = "*";
    refuse = new Set(["vO2_max"]);
    await syncOura(10);
    expect(asked.map((a) => a.path)).toEqual(expect.arrayContaining(["enhanced_tag", "daily_stress", "daily_resilience", "daily_cardiovascular_age", "vO2_max"]));
    expect(stored.refused).toEqual(["heart_health"]);
  });
});

describe("Oura's granted scopes", () => {
  it("are read without Oura's extapi: prefix", async () => {
    const { syncOura, scopeList, ouraStatus } = await import("../api/_lib/oura");
    expect(scopeList("extapi:personal extapi:daily extapi:workout")).toEqual(["personal", "daily", "workout"]);
    stored.scopes = "extapi:personal extapi:daily extapi:workout extapi:session extapi:tag extapi:stress extapi:heart_health";
    refuse = new Set();
    await syncOura(10);
    expect(asked.map((a) => a.path)).toEqual(expect.arrayContaining(["workout", "session", "enhanced_tag", "daily_stress", "vO2_max"]));
    expect(saved).toHaveLength(1);
    expect((await ouraStatus({ headers: { host: "b" } } as any)).workouts).toBe(true);
  });
  it("pull 90 days the first time a part syncs, then only recent days", async () => {
    const { syncOura } = await import("../api/_lib/oura");
    refuse = new Set();
    await syncOura(10);
    const first = asked.find((a) => a.path === "workout")!.start;
    asked.length = 0;
    await syncOura(10);
    const next = asked.find((a) => a.path === "workout")!.start;
    expect(Date.parse(next) - Date.parse(first)).toBe(80 * 86_400_000);
  });
});

describe("each sync", () => {
  it("keeps what Oura sent, so Settings can say when Oura had no workouts", async () => {
    const { syncOura, ouraStatus } = await import("../api/_lib/oura");
    stored.scopes = "extapi:personal extapi:daily extapi:workout extapi:tag";
    refuse = new Set();
    await syncOura(10);
    const { counts } = await ouraStatus({ headers: { host: "b" } } as any);
    expect(counts).toMatchObject({ nights: 1, workouts: 1, tags: 0 });
  });
});
