import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { DEFAULT_GOALS } from "../shared/goals";

const HEALTH_KEY = "bloom_test-key-abcdefghijklmnopqrstuvwxyz";

/**
 * The partner-view rule (CLAUDE.md rule 4): care information (appointments, scans, labs) is shared with
 * the partner; goals, weight, DEXA, workouts, food and tags never reach the partner's login.
 * The database is faked: a session lookup answers with `role`, everything else with canned rows.
 */
let role: "me" | "partner" = "partner";
let mainSettings: Record<string, unknown> = { heightIn: 65 };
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
      if (text.includes("FROM care_contacts")) return { rows: [{ id: 1, name: "Front desk", role: "office", phone: "415 555 0123" }] };
      if (text.includes("INSERT INTO care_contacts")) return { rows: [{ id: 2, name: "Dr. Lee", role: "ob" }] };
      if (text.includes("FROM weights")) return { rows: [{ id: 1, date: "2026-12-01", lb: 139.4 }] };
      if (text.includes("FROM body_scans")) return { rows: [{ id: 1, date: "2026-09-01", bodyFatPct: 27 }] };
      if (text.includes("FROM workouts")) return { rows: [{ id: 1, date: "2026-12-01", type: "yoga" }] };
      if (text.includes("key='health_import'") && text.startsWith("SELECT")) {
        return { rows: [{ value: { hash: createHash("sha256").update("bloom_test-key-abcdefghijklmnopqrstuvwxyz").digest("hex"), createdAt: "2026-12-01", lastUsed: null, lastCount: null } }] };
      }
      if (text.includes("FROM settings WHERE key='main'")) return { rows: [{ value: mainSettings }] };
      if (text.includes("oura_tokens") || text.includes("FROM settings")) return { rows: [] };
      return { rows: [] };
    },
  };
});
vi.mock("../api/_lib/oura", () => ({
  ouraStatus: async () => ({ configured: false, connected: false }),
  authorizeUrl: async () => "", disconnectOura: async () => {}, finishConnect: async () => {}, syncOura: async () => 0,
}));

function call(handler: (req: any, res: any) => unknown, query: Record<string, string>, method = "GET", body?: unknown, headers: Record<string, string> = { cookie: "bloom_session=abcdefghijklmnopqrstuvwxyz" }) {
  const req = { method, query, body, headers, url: "/api/x" };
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
  mainSettings = { heightIn: 65 };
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

  it("leaves height out of the partner's settings", async () => {
    const { default: settings } = await import("../api/settings");
    role = "partner";
    expect((await call(settings, {})).body.settings.heightIn).toBeNull();
    role = "me";
    expect((await call(settings, {})).body.settings.heightIn).toBe(65);
  });

  it("gives the partner the pregnancy calendar (appointments with time and place, scans) and labs", async () => {
    mainSettings = {
      heightIn: 65,
      pregnancy: {
        positiveTestDate: "2026-12-11", lmp: "2026-11-07", dueDate: "2027-08-14", dueDateSource: "lmp", questions: [],
        appointments: [{ id: "a", date: "2027-01-06", title: "First visit", time: "09:30", place: "Dr. Lee", kind: "first-visit" }],
        scans: [{ id: "s", date: "2027-01-06", kind: "dating" }],
      },
    };
    role = "partner";
    const { default: settings } = await import("../api/settings");
    const preg = (await call(settings, {})).body.settings.pregnancy;
    expect(preg.appointments[0]).toMatchObject({ date: "2027-01-06", time: "09:30", place: "Dr. Lee", kind: "first-visit" });
    expect(preg.scans).toHaveLength(1);
    const { default: logs } = await import("../api/logs");
    expect((await call(logs, {})).body.labs).toHaveLength(1);
  });

  it("serves goals to the main account", async () => {
    role = "me";
    const { default: settings } = await import("../api/settings");
    const r = await call(settings, { goals: "1" });
    expect(r.status).toBe(200);
    expect(r.body.goals.map((g: any) => g.kind)).toEqual(["conceive", "lose", "maintain", "body_comp"]);
  });

  it("leaves weight, DEXA, workouts and food out of the partner's data, but shares labs", async () => {
    const { default: logs } = await import("../api/logs");
    role = "partner";
    const theirs = (await call(logs, {})).body;
    for (const k of ["weights", "scans", "workouts", "activityGoals", "meals", "foods", "combos", "tags"]) expect(theirs[k], k).toEqual([]);
    expect(queries.some((x) => /FROM (weights|body_scans|workouts|meals|foods|combos|targets|tags)/.test(x))).toBe(false);
    expect(theirs.labs).toHaveLength(1);
    role = "me";
    const mine = (await call(logs, {})).body;
    for (const k of ["labs", "weights", "scans", "workouts"]) expect(mine[k], k).toHaveLength(1);
  });

  it("shares overnight temperature, breathing rate and heart rate with the partner, but not activity or sleep", async () => {
    const { default: logs } = await import("../api/logs");
    role = "partner";
    await call(logs, {});
    const sql = queries.find((x) => x.includes("FROM wearable_days"))!;
    for (const col of ["temp_dev", "resp_rate", "avg_hr"]) expect(sql, col).toContain(col);
    for (const col of ["steps", "active_kcal", "sleep_score"]) expect(sql, col).not.toContain(col);
  });

  it("refuses every weight, DEXA, workout, food and target route to the partner (403)", async () => {
    const { default: logs } = await import("../api/logs");
    role = "partner";
    for (const kind of ["weights", "scans", "scan-pdf", "workouts", "activity-goals", "meals", "foods", "combos", "targets", "tags", "day-entry"]) {
      for (const m of ["GET", "POST", "PUT", "DELETE"]) {
        const r = await call(logs, { body: kind, id: "1" }, m, { date: "2026-12-01", lb: 140 });
        expect(r.status, `${m} ${kind}`).toBe(403);
      }
    }
    expect(queries.some((x) => /weights|body_scans|workouts|activity_goals|meals|foods|combos|targets|tags|import_batches/.test(x))).toBe(false);
  });

  it("refuses the evidence log to the partner: no reading, adding, editing or removing (403)", async () => {
    const { default: logs } = await import("../api/logs");
    role = "partner";
    queries.length = 0;
    for (const m of ["POST", "PATCH", "DELETE"]) {
      const r = await call(logs, { evidence: "1", id: "1" }, m, { text: "changed", items: [{ date: "2026-12-01", kind: "note", text: "x" }] });
      expect(r.status, m).toBe(403);
    }
    expect(queries.some((x) => /evidence/.test(x))).toBe(false);
  });

  it("refuses the day story read to the partner (it reads her food library and tags)", async () => {
    const { default: extract } = await import("../api/import-extract");
    role = "partner";
    const r = await call(extract, {}, "POST", { source: "day", text: "Wine with dinner", date: "2026-12-05" });
    expect(r.status).toBe(403);
    expect(queries.some((x) => /foods|tags/.test(x))).toBe(false);
  });

  it("refuses the prenatal label read to the partner (it's her food data)", async () => {
    const { default: extract } = await import("../api/import-extract");
    role = "partner";
    const r = await call(extract, {}, "POST", { source: "supplement", text: "Ritual Essential Prenatal" });
    expect(r.status).toBe(403);
  });

  it("serves weights to the main account", async () => {
    const { default: logs } = await import("../api/logs");
    role = "me";
    const r = await call(logs, { body: "weights" });
    expect(r.status).toBe(200);
    expect(r.body.weights).toHaveLength(1);
  });

  it("refuses the Apple Health key settings to the partner (403)", async () => {
    const { default: logs } = await import("../api/logs");
    role = "partner";
    for (const m of ["GET", "POST", "DELETE"]) expect((await call(logs, { body: "health-token" }, m)).status, m).toBe(403);
    expect(queries.some((x) => x.includes("health_import"))).toBe(false);
  });

  it("lets the Shortcut's key add workouts, and nothing else", async () => {
    const { default: logs } = await import("../api/logs");
    const workout = { type: "Traditional Strength Training", start: "2026-12-05T07:00:00-08:00", end: "2026-12-05T07:45:00-08:00" };
    const bearer = (k: string) => ({ authorization: `Bearer ${k}` });
    // No key, a wrong key, or a GET: refused, and nothing is saved.
    expect((await call(logs, { body: "health-import" }, "POST", workout, {})).status).toBe(401);
    expect((await call(logs, { body: "health-import" }, "POST", workout, bearer("bloom_wrong-key-abcdefghijklmnopqrstuvwxyz"))).status).toBe(401);
    expect(queries.some((x) => x.includes("workouts"))).toBe(false);
    // The right key saves, and the answer carries counts only.
    const ok = await call(logs, { body: "health-import" }, "POST", workout, bearer(HEALTH_KEY));
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ ok: true, added: 1, merged: 0, skipped: [] });
    // The same key opens no other route: without a login cookie everything else is 401.
    for (const query of [{} as Record<string, string>, { body: "weights" }, { body: "workouts" }, { body: "health-token" }, { labs: "1" }]) {
      expect((await call(logs, query, "GET", undefined, bearer(HEALTH_KEY))).status, JSON.stringify(query)).toBe(401);
    }
  });

  it("shares the care team with the partner, who can read, add and remove contacts", async () => {
    role = "partner";
    const { default: settings } = await import("../api/settings");
    const list = await call(settings, { care: "1" });
    expect(list.status).toBe(200);
    expect(list.body.contacts[0]).toMatchObject({ name: "Front desk", phone: "415 555 0123" });
    const added = await call(settings, { care: "1" }, "POST", { contact: { name: "Dr. Lee", role: "ob" } });
    expect(added.status).toBe(200);
    expect(added.body.contact.name).toBe("Dr. Lee");
    expect((await call(settings, { care: "1", id: "2" }, "DELETE")).status).toBe(200);
    expect((await call(settings, { care: "1" }, "POST", { contact: { role: "ob" } })).status).toBe(400);
  });
});
