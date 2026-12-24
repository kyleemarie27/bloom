import { beforeEach, describe, expect, it, vi } from "vitest";
import { addDays } from "../shared/dates";
import { dataNotes, draftProblems, experimentToCheck, formatsFor, isComplete, sameFact, type DailyRead, type PastRead } from "../shared/dailyRead";
import type { Meal } from "../shared/food";

const D = "2026-12-24";
const past = (daysAgo: number, format: PastRead["format"], o: Partial<PastRead> = {}): PastRead => ({ date: addDays(D, -daysAgo), format, title: "", covered: [], ...o });
const body = Array.from({ length: 90 }, (_, i) => `word${i}`).join(" ");
const read = (o: Partial<DailyRead> = {}): DailyRead => ({ format: "myth", title: "Heartburn and baby hair", body, deeper: "More.", covered: ["Heartburn tracks with newborn hair in one small study"], ...o });

describe("which formats are on offer", () => {
  it("never offers one from the last 3 days, and favors what's gone unused longest", () => {
    const f = formatsFor(D, [past(1, "myth"), past(2, "study"), past(3, "world"), past(9, "plate")], { data: true, visitInDays: null });
    expect(f).toEqual(["data", "experiment", "plate"]);
  });
  it("offers her data only when there is some, and a visit only when one is near", () => {
    const f = formatsFor(D, [], { data: false, visitInDays: 40 });
    expect(f).not.toContain("data");
    expect(f).not.toContain("coming");
    expect(formatsFor(D, [], { data: true, visitInDays: 2 })).toEqual(["coming"]);
  });
  it("always has something to offer, simulated over 60 days", () => {
    const h: PastRead[] = [];
    for (let i = 0; i < 60; i++) {
      const date = addDays(D, i);
      const f = formatsFor(date, h, { data: false, visitInDays: null });
      expect(f.length).toBeGreaterThan(0);
      if (h.length) expect(f).not.toContain(h.at(-1)!.format);
      h.push({ date, format: f[0], title: "", covered: [], experiment: f[0] === "experiment" ? "Walk after lunch" : "" });
    }
    expect(new Set(h.map((x) => x.format)).size).toBeGreaterThanOrEqual(6);
  });
  it("comes back to an experiment once, 3 days later", () => {
    const e = past(3, "experiment", { experiment: "Morning light" });
    expect(formatsFor(D, [e], { data: true, visitInDays: null })).toEqual(["followup"]);
    expect(experimentToCheck(D, [{ ...e, date: addDays(D, -2) }])).toBeNull();
    expect(experimentToCheck(addDays(D, 1), [e, past(0, "followup")])).toBeNull();
  });
});

describe("the memory", () => {
  it("knows a reworded fact from a new one", () => {
    expect(sameFact("Ginger has good evidence for easing nausea", "Good evidence shows ginger eases nausea")).toBe(true);
    expect(sameFact("Ginger has good evidence for easing nausea", "Choline helps build the hippocampus")).toBe(false);
  });
  it("sends a repeat, an overlong or an off-menu draft back", () => {
    expect(draftProblems(read(), ["myth"], [])).toEqual([]);
    expect(draftProblems(read(), ["myth"], [past(20, null, { covered: ["A small study: heartburn tracks with newborn hair"] })])[0]).toMatch(/already covered/);
    expect(draftProblems(read({ body: `${body} ${body}` }), ["myth"], [])[0]).toMatch(/180 words/);
    expect(draftProblems(read(), ["plate"], [])[0]).toMatch(/format/);
  });
  it("never shows a blank read", () => {
    expect(isComplete({ title: "T", format: "myth", body: "Too short", deeper: "", covered: [] })).toBe(false);
    expect(isComplete(read())).toBe(true);
  });
});

describe("her data notes", () => {
  const meal = (date: string, caffeineMg: number, name = "Latte"): Meal => ({ date, slot: "breakfast", source: "tap", items: [{ name, amount: null, kcal: 1200, proteinG: 30, carbsG: 0, fatG: 0, fiberG: 0, micros: { caffeineMg }, confidence: null }] });
  it("compares caffeine with the next night's sleep, only with enough days", () => {
    const meals = Array.from({ length: 10 }, (_, i) => meal(addDays(D, -i - 1), i % 2 ? 250 : 50));
    const nights = meals.map((m) => ({ date: addDays(m.date, 1), sleepScore: m.items[0].micros.caffeineMg! > 200 ? 70 : 80 }));
    expect(dataNotes({ today: D, meals, nights, workouts: [] }).join("\n")).toMatch(/10 points lower.*5 days vs 5/);
    expect(dataNotes({ today: D, meals: meals.slice(0, 4), nights, workouts: [] }).join("\n")).not.toMatch(/Sleep score/);
  });
  it("says nothing with nothing logged, and never brings up vitals or weight", () => {
    expect(dataNotes({ today: D, meals: [], nights: [{ date: D, sleepScore: 60 }], workouts: [] })).toEqual([]);
    const all = dataNotes({ today: D, meals: [meal(addDays(D, -1), 90), meal(addDays(D, -2), 90), meal(addDays(D, -3), 90)], nights: [], workouts: [] }).join("\n");
    expect(all).toMatch(/Caffeine: 90 mg/);
    expect(all).not.toMatch(/temperature|heart|HRV|breath|weight/i);
  });
});

// The route: one read per reader, and the partner's never sees her body data.
let role: "me" | "partner" = "me";
const sent: { system: string; content: { text: string }[] }[] = [];
const saved: any[][] = [];
let drafts: DailyRead[] = [];
vi.mock("../api/_lib/db", () => ({
  HttpError: class extends Error { constructor(public status: number, m: string) { super(m); } },
  q: async (text: string, p: any[]) => {
    if (text.includes("UPDATE sessions")) return { rows: [{ id_hash: "h", role }] };
    if (text.includes("INSERT INTO daily_reads")) saved.push(p);
    if (text.includes("key='memory'")) return { rows: [{ value: { facts: [{ id: "1", text: "Weighs herself on Mondays", added: D }] } }] };
    if (text.includes("FROM deep_dives")) return { rows: [{ date: "2026-12-20", content: { title: "Old article", takeaways: ["The placenta takes over around ten weeks"] } }] };
    return { rows: [] };
  },
}));
vi.mock("../api/_lib/claude", () => ({ fakeAi: () => false, askJson: async (o: any) => { sent.push(o); return drafts.shift(); } }));

async function post(context: unknown) {
  const { default: handler } = await import("../api/deep-dive");
  const out: any = {};
  const res: any = { setHeader() {}, status(c: number) { out.status = c; return res; }, json(b: unknown) { out.body = b; return res; } };
  await handler({ method: "POST", query: {}, headers: { cookie: "bloom_session=abcdefghijklmnopqrstuvwxyz" }, body: { date: D, key: "k", context } } as any, res);
  return out;
}

describe("POST /api/deep-dive", () => {
  const context = { pregnant: true, body: { dataNotes: ["Caffeine: 180 mg a day"] } };
  beforeEach(() => { sent.length = 0; saved.length = 0; });

  it("gives her read her data and the memory of older articles", async () => {
    role = "me"; drafts = [read()];
    expect((await post(context)).status).toBe(200);
    expect(sent[0].content[0].text).toMatch(/180 mg/);
    expect(sent[0].content[0].text).toMatch(/placenta takes over/);
    expect(saved[0][1]).toBe("me");
  });
  it("keeps her body data and what she told Ask out of the partner's, even if it's sent", async () => {
    role = "partner"; drafts = [read()];
    await post(context);
    expect(JSON.stringify(sent[0])).not.toMatch(/180 mg|Mondays/);
    expect(sent[0].content[0].text).not.toMatch(/Your data/);
    expect(saved[0][1]).toBe("partner");
  });
  it("sends a repeat back once with the reason", async () => {
    role = "me"; drafts = [read({ covered: ["Placenta takes over around ten weeks"] }), read({ title: "Second" })];
    expect((await post(context)).body.title).toBe("Second");
    expect(sent[1].content[0].text).toMatch(/already covered/);
  });
});
