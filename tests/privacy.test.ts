import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_GOALS } from "../shared/goals";

/**
 * The partner-view rule (CLAUDE.md): goals and labs never reach the partner's login.
 * The database is faked: a session lookup answers with `role`, everything else with canned rows.
 */
let role: "me" | "partner" = "partner";
const queries: string[] = [];

vi.mock("../api/_lib/db", () => {
  class HttpError extends Error {
    constructor(public status: number, message: string) {
      super(message);
    }
  }
  return {
    HttpError,
    q: async (text: string) => {
      queries.push(text);
      if (text.includes("UPDATE sessions")) return { rows: [{ id_hash: "h", role }] };
      if (text.includes("FROM goals")) return { rows: DEFAULT_GOALS.map((g, i) => ({ ...g, id: i + 1, started: "2026-12-01" })) };
      if (text.includes("FROM lab_results")) return { rows: [{ id: 1, date: "2026-11-01", test: "TSH", valueNum: 1.8 }] };
      if (text.includes("FROM weights")) return { rows: [{ id: 1, date: "2026-12-01", lb: 139.4 }] };
      if (text.includes("FROM body_scans")) return { rows: [{ id: 1, date: "2026-09-01", bodyFatPct: 27 }] };
      if (text.includes("FROM workouts")) return { rows: [{ id: 1, date: "2026-12-01", type: "yoga" }] };
      if (text.includes("oura_tokens") || text.includes("FROM settings")) return { rows: [] };
      return { rows: [] };
    },
  };
});
vi.mock("../api/_lib/oura", () => ({
  ouraStatus: async () => ({ configured: false, connected: false }),
  authorizeUrl: async () => "", disconnectOura: async () => {}, finishConnect: async () => {}, syncOura: async () => 0,
}));

function call(handler: (req: any, res: any) => unknown, query: Record<string, string>, method = "GET", body?: unknown) {
  const req = { method, query, body, headers: { cookie: "bloom_session=abcdefghijklmnopqrstuvwxyz" }, url: "/api/x" };
  const out: { status: number; body: any } = { status: 0, body: null };
  const res: any = {
    headersSent: false,
    setHeader() {},
    status(c: number) { out.status = c; return res; },
    json(b: unknown) { out.body = b; res.headersSent = true; return res; },
  };
  return Promise.resolve(handler(req, res)).then(() => out);
}

beforeEach(() => {
  queries.length = 0;
});

describe("partner view privacy", () => {
  it("refuses goals to the partner (403) without touching the goals table", async () => {
    role = "partner";
    const { default: settings } = await import("../api/settings");
    for (const m of ["GET", "PUT"]) {
      const r = await call(settings, { goals: "1" }, m, { goals: DEFAULT_GOALS });
      expect(r.status).toBe(403);
    }
    expect(queries.some((x) => x.includes("goals"))).toBe(false);
  });

  it("serves goals to the main account", async () => {
    role = "me";
    const { default: settings } = await import("../api/settings");
    const r = await call(settings, { goals: "1" });
    expect(r.status).toBe(200);
    expect(r.body.goals.map((g: any) => g.kind)).toEqual(["conceive", "lose", "maintain", "body_comp"]);
  });

  it("leaves labs, weight, DEXA and workouts out of the partner's data", async () => {
    const { default: logs } = await import("../api/logs");
    role = "partner";
    const theirs = (await call(logs, {})).body;
    for (const k of ["labs", "weights", "scans", "workouts", "activityGoals"]) expect(theirs[k], k).toEqual([]);
    expect(queries.some((x) => /FROM (weights|body_scans|workouts|lab_results)/.test(x))).toBe(false);
    role = "me";
    const mine = (await call(logs, {})).body;
    for (const k of ["labs", "weights", "scans", "workouts"]) expect(mine[k], k).toHaveLength(1);
  });

  it("refuses every weight, DEXA and workout route to the partner (403)", async () => {
    const { default: logs } = await import("../api/logs");
    role = "partner";
    for (const kind of ["weights", "scans", "scan-pdf", "workouts", "activity-goals"]) {
      for (const m of ["GET", "POST", "PUT", "DELETE"]) {
        const r = await call(logs, { body: kind, id: "1" }, m, { date: "2026-12-01", lb: 140 });
        expect(r.status, `${m} ${kind}`).toBe(403);
      }
    }
    expect(queries.some((x) => /weights|body_scans|workouts|activity_goals/.test(x))).toBe(false);
  });

  it("serves weights to the main account", async () => {
    const { default: logs } = await import("../api/logs");
    role = "me";
    const r = await call(logs, { body: "weights" });
    expect(r.status).toBe(200);
    expect(r.body.weights).toHaveLength(1);
  });
});
