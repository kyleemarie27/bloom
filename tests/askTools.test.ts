import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Ask's look-ups read her whole history, so (CLAUDE.md rule 4) only the main account's own login gets
 * them: never the partner, and never because the browser says so. The database and the SDK are faked.
 */
let role: "me" | "partner" = "me";
const queries: { text: string; params: unknown[] }[] = [];
const calls: any[] = [];
let script: any[] = [];

vi.mock("../api/_lib/db", () => {
  class HttpError extends Error {
    constructor(public status: number, message: string) {
      super(message);
    }
  }
  return {
    HttpError,
    q: async (text: string, params: unknown[] = []) => {
      queries.push({ text, params });
      if (text.includes("UPDATE sessions")) return { rows: [{ id_hash: "h", role }] };
      if (text.includes("FROM meals") && text.includes("BETWEEN")) {
        return { rows: [{ date: "2026-11-02", slot: "dinner", kcal: 520, protein_g: 38, items: [{ name: "Salmon", amount: "5 oz", kcal: 290, proteinG: 31, fiberG: 0 }, { name: "Rice", kcal: 230, proteinG: 7, fiberG: 1 }] }] };
      }
      if (text.includes("FROM wearable_days")) return { rows: [{ date: "2026-11-02", sleep_score: 81, hrv: "44.0", rhr: 58, resp_rate: "15.2", temp_dev: "0.20", steps: 9000, active_kcal: 410, active_target_kcal: 500 }] };
      if (text.includes("FROM tags")) return { rows: [{ date: "2026-11-02", name: "Alcohol", amount: "2.0", at: null }] };
      return { rows: [] };
    },
  };
});
vi.mock("../api/_lib/memory", () => ({ loadFacts: async () => [], saveFacts: async (f: unknown) => f, factsPrompt: () => "" }));
vi.mock("../api/_lib/claude", () => ({
  MODEL: "test-model", US_ENGLISH: "", apiKey: () => "k", requireClaude: () => {}, fakeAi: () => false, askJson: async () => ({}),
}));
vi.mock("@anthropic-ai/sdk", () => {
  class APIError extends Error {}
  class Anthropic {
    static APIError = APIError;
    static AuthenticationError = class extends APIError {};
    static RateLimitError = class extends APIError {};
    beta = {
      messages: {
        stream: (params: any) => {
          calls.push(structuredClone(params));
          const final = script.shift() ?? { stop_reason: "end_turn", content: [{ type: "text", text: "ok" }] };
          const text = final.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("");
          return {
            async *[Symbol.asyncIterator]() {
              if (text) yield { type: "content_block_delta", delta: { type: "text_delta", text } };
            },
            finalMessage: async () => final,
          };
        },
      },
    };
  }
  return { default: Anthropic };
});

function ask(body: unknown) {
  const req = { method: "POST", query: {}, body, headers: { cookie: "bloom_session=abcdefghijklmnopqrstuvwxyz" }, url: "/api/ask" };
  const out = { status: 0, text: "", body: null as any };
  const res: any = {
    headersSent: false,
    setHeader() {},
    status(c: number) { out.status = c; return res; },
    write(t: string) { out.text += t; res.headersSent = true; },
    end() { res.headersSent = true; },
    json(b: unknown) { out.body = b; res.headersSent = true; },
  };
  return import("../api/ask").then(({ default: h }) => Promise.resolve(h(req as any, res)).then(() => out));
}

const question = { messages: [{ role: "user", content: "How did October compare to November?" }], context: { today: "2026-12-07" } };

beforeEach(() => {
  queries.length = 0;
  calls.length = 0;
  script = [];
});

describe("Ask's look-ups", () => {
  it("are never offered to the partner's login, whatever the browser sends", async () => {
    role = "partner";
    for (const context of [{ today: "2026-12-07" }, { today: "2026-12-07", viewer: "me" }]) {
      await ask({ ...question, context });
      expect(calls.at(-1).tools).toBeUndefined();
    }
  });

  it("are not offered when the main account views as the partner", async () => {
    role = "me";
    await ask({ ...question, context: { today: "2026-12-07", viewer: "partner" } });
    expect(calls[0].tools).toBeUndefined();
  });

  it("let the main account read any dates and answer from them", async () => {
    role = "me";
    script = [
      { stop_reason: "tool_use", content: [{ type: "tool_use", id: "t1", name: "get_days", input: { from: "2026-11-01", to: "2026-11-03" } }] },
      { stop_reason: "end_turn", content: [{ type: "text", text: "November was steadier." }] },
    ];
    const out = await ask(question);
    expect(calls[0].tools.map((t: any) => t.name)).toContain("get_days");
    expect(out.text).toBe("November was steadier.");
    const result = calls[1].messages.at(-1).content[0];
    expect(result).toMatchObject({ type: "tool_result", tool_use_id: "t1" });
    const day = JSON.parse(result.content).days[0];
    expect(day.foodTotals).toEqual({ kcal: 520, proteinG: 38, fiberG: 1, slots: ["dinner"] });
    expect(day.oura).toMatchObject({ hrvMs: 44, breathsPerMin: 15.2, moveGoalKcal: 500, tempVsBaselineF: 0.36 });
    expect(queries.find((x) => x.text.includes("FROM wearable_days"))!.text).toContain("resp_rate");
    expect(day.labels).toEqual(["Alcohol 2"]);
    // Journal reads only her own answers.
    expect(queries.find((x) => x.text.includes("FROM journal"))!.text).toContain("author='me'");
  });

  it("turn bad or oversized ranges into a note for the model, without querying", async () => {
    role = "me";
    script = [
      { stop_reason: "tool_use", content: [
        { type: "tool_use", id: "a", name: "get_days", input: { from: "2026-01-01", to: "2026-12-01" } },
        { type: "tool_use", id: "b", name: "get_days", input: { from: "2026-01-01'; DROP TABLE meals;--", to: "2026-01-02" } },
        { type: "tool_use", id: "c", name: "drop_everything", input: {} },
      ] },
    ];
    await ask(question);
    const results = calls[1].messages.at(-1).content;
    expect(results.every((r: any) => r.is_error)).toBe(true);
    expect(results[0].content).toMatch(/at most 62 days/i);
    expect(queries.some((x) => /FROM (meals|day_logs)/.test(x.text))).toBe(false);
  });

  it("stop looking after a few rounds and answer", async () => {
    role = "me";
    const lookup = { stop_reason: "tool_use", content: [{ type: "tool_use", id: "x", name: "get_body_scans", input: {} }] };
    script = Array.from({ length: 5 }, () => structuredClone(lookup));
    await ask(question);
    expect(calls).toHaveLength(6);
    expect(calls[5].tool_choice).toEqual({ type: "none" });
  });

  it("search meals with her words taken literally", async () => {
    role = "me";
    script = [{ stop_reason: "tool_use", content: [{ type: "tool_use", id: "s", name: "search_meals", input: { text: "100%_oat" } }] }];
    await ask(question);
    const sq = queries.find((x) => x.text.includes("ILIKE"))!;
    expect(sq.params).toEqual(["%100\\%\\_oat%"]);
  });
});
