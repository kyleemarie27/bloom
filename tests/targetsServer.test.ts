import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_GOALS } from "../shared/goals";
import { DEFAULT_SETTINGS } from "../shared/types";

/**
 * "A new weigh-in, DEXA or workout recalculates targets within a minute, with the reason saved."
 * The save routes call recomputeTargets in the same request, so the new target exists before the
 * response comes back. The database is an in-memory fake: just the targets table and canned inputs.
 */
const targets = new Map<string, any>();
let weights: { date: string; lb: number; takenAt: null; source: string }[] = [];
let scans: any[] = [];
const workouts: any[] = [];
const recomputes: string[] = [];

vi.mock("../api/_lib/db", () => ({
  HttpError: class extends Error { constructor(public status: number, m: string) { super(m); } },
  getPool: () => ({}),
  q: async (text: string, p: any[] = []) => {
    if (text.includes("UPDATE sessions")) return { rows: [{ id_hash: "h", role: "me" }] };
    if (text.startsWith("INSERT INTO targets")) {
      const [date, kcal, proteinG, carbsG, fatG, burnEstimate, mode, reason, inputs] = p;
      targets.set(date, { date, kcal, proteinG, carbsG, fatG, burnEstimate, mode, reason, inputs: JSON.parse(inputs) });
      recomputes.push(date);
      return { rows: [] };
    }
    if (text.includes("FROM targets WHERE date <= $1")) {
      const rows = [...targets.values()].filter((t) => t.date <= p[0]).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 1);
      return { rows };
    }
    if (text.includes("FROM targets WHERE date=$1")) return { rows: targets.has(p[0]) ? [targets.get(p[0])] : [] };
    if (text.includes("burn_estimate AS burn")) return { rows: [...targets.values()].filter((t) => t.date >= p[0] && t.date < p[1]).map((t) => ({ burn: t.burnEstimate })) };
    if (text.startsWith("INSERT INTO weights")) {
      weights.push({ date: p[0], lb: p[2], takenAt: null, source: "manual" });
      return { rows: [{ id: weights.length, date: p[0], lb: p[2] }] };
    }
    if (text.startsWith("INSERT INTO body_scans")) {
      scans.push({ date: p[0], bodyFatPct: p[2], totalLb: p[3], fatLb: p[4], leanLb: p[5], bmcLb: p[6] });
      return { rows: [{ id: scans.length }] };
    }
    if (text.startsWith("INSERT INTO workouts")) {
      workouts.push({ date: p[0], type: p[1], minutes: p[2], kcal: p[3], source: p[6] });
      return { rows: [{ id: workouts.length, date: p[0] }] };
    }
    if (text.includes("FROM weights")) return { rows: weights };
    if (text.includes("FROM body_scans")) return { rows: scans };
    if (text.includes("FROM workouts")) return { rows: workouts.filter((w) => !p.length || w.date === p[0]) };
    if (text.includes("FROM goals") && text.includes("kind='lose'")) return { rows: [] };
    if (text.includes("FROM goals")) return { rows: DEFAULT_GOALS.map((g, i) => ({ ...g, id: i + 1, started: "2026-11-01" })) };
    if (text.includes("key='main'")) return { rows: [{ value: { ...DEFAULT_SETTINGS } }] };
    return { rows: [] };
  },
}));

function call(handler: (req: any, res: any) => unknown, query: Record<string, string>, method: string, body?: unknown) {
  const req = { method, query, body, url: "/api/x", headers: { cookie: "bloom_session=abcdefghijklmnopqrstuvwxyz", "x-bloom-today": "2026-12-05" } };
  const out: { status: number; body: any } = { status: 0, body: null };
  const res: any = { headersSent: false, setHeader() {}, status(c: number) { out.status = c; return res; }, json(b: unknown) { out.body = b; res.headersSent = true; return res; } };
  return Promise.resolve(handler(req, res)).then(() => out);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-05T18:00:00Z"));
  targets.clear();
  recomputes.length = 0;
  weights = Array.from({ length: 10 }, (_, i) => ({ date: `2026-11-${String(20 + i).padStart(2, "0")}`, lb: 140, takenAt: null, source: "manual" }));
  scans = [];
  workouts.length = 0;
});

describe("targets recalculate on new body data, in the same request", () => {
  it("a weigh-in saves today's target with its reason before the response", async () => {
    const { default: logs } = await import("../api/logs");
    const r = await call(logs, { body: "weights" }, "POST", { date: "2026-12-05", lb: 139.6 });
    expect(r.status).toBe(200);
    expect(recomputes).toEqual(["2026-12-05"]);
    const t = targets.get("2026-12-05");
    expect(t.kcal).toBeGreaterThanOrEqual(t.inputs.parts.floorKcal);
    expect(t.reason).toMatch(/^Target set at [\d,]+ kcal, from your weight until a DEXA is loaded\.$/);
  });

  it("a DEXA with more lean mass than estimated moves the target and says why", async () => {
    const { default: logs } = await import("../api/logs");
    await call(logs, { body: "weights" }, "POST", { date: "2026-12-05", lb: 140 });
    const before = targets.get("2026-12-05").kcal;
    const r = await call(logs, { body: "scans" }, "POST", { scan: { date: "2026-12-04", bodyFatPct: 18, totalLb: 140, fatLb: 25.2, leanLb: 109, bmcLb: 5.8 } });
    expect(r.status).toBe(200);
    const t = targets.get("2026-12-05");
    expect(t.kcal).toBeGreaterThan(before);
    expect(t.reason).toMatch(/up \d+, because your DEXA shows more lean mass than Bloom estimated/);
  });

  it("a logged workout recalculates too, and the floor rises with it", async () => {
    const { default: logs } = await import("../api/logs");
    await call(logs, { body: "weights" }, "POST", { date: "2026-12-05", lb: 140 });
    const floor = targets.get("2026-12-05").inputs.parts.floorKcal;
    await call(logs, { body: "workouts" }, "POST", { workout: { date: "2026-12-05", type: "strength", minutes: 60, kcal: 300 } });
    expect(recomputes).toHaveLength(2);
    expect(targets.get("2026-12-05").inputs.parts.floorKcal).toBe(floor + 300);
  });
});
