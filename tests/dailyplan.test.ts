import { describe, expect, it } from "vitest";
import { cleanPlan } from "../api/daily-note";
import { dailyTodos, weekContent } from "../src/content/pregnancy";

describe("today's plan", () => {
  it("keeps usable plans and drops thin ones", () => {
    expect(cleanPlan({ todos: [{ t: "Only one", why: "" }] })).toBeNull();
    const p = cleanPlan({ todos: [{ t: " A ", why: "a" }, { t: "B", why: "b" }, { t: "C", why: "c" }, { t: "D", why: "d" }], partner: { t: "Cook", why: "" }, ask: ["Q1", "", "Q2"] });
    expect(p?.todos.map((t) => t.t)).toEqual(["A", "B", "C"]);
    expect(p?.ask).toEqual(["Q1", "Q2"]);
  });

  it("without AI, still gives three to-dos and one aimed at a logged symptom", () => {
    const todos = dailyTodos(weekContent(6), 2, 44, ["Nausea"]);
    expect(todos).toHaveLength(3);
    expect(todos.some((t) => /nausea/i.test(t.why ?? ""))).toBe(true);
    expect(dailyTodos(weekContent(6), 2, 44)).toHaveLength(3);
  });
});
