import { describe, expect, it } from "vitest";
import { addDays } from "../shared/dates";
import { findPatterns, outcomeByDay, patternLine, plateLine } from "../shared/insights";
import type { Tag } from "../shared/tags";

const from = "2026-09-01";
const days = Array.from({ length: 60 }, (_, i) => addDays(from, i));
// A steady pseudo-random wobble so tests are repeatable.
const wobble = (i: number) => ((i * 37) % 7) - 3;

function data(opts: { wineEffect: number; lutealEffect?: number; wineInLuteal?: boolean }) {
  const phaseOf = (d: string) => (days.indexOf(d) % 28 >= 14 ? "luteal" : "follicular");
  const wine = new Set(days.filter((d, i) => (opts.wineInLuteal ? phaseOf(d) === "luteal" && i % 3 === 0 : i % 5 === 0)));
  const tags: Tag[] = [];
  for (const d of days) {
    tags.push({ date: d, name: "Magnesium" }); // logged every day: a logging day
    if (wine.has(d)) tags.push({ date: d, name: "Alcohol", amount: 2 });
  }
  const nights = days.map((d, i) => ({
    date: addDays(d, 1),
    sleepScore: 80 + wobble(i) + (wine.has(d) ? opts.wineEffect : 0) + (phaseOf(d) === "luteal" ? opts.lutealEffect ?? 0 : 0),
    hrv: 50 + wobble(i + 2), rhr: 55,
  }));
  return { from, to: days[days.length - 1], tags, meals: [], workouts: [], nights, weights: [], phaseOf };
}

describe("patterns", () => {
  it("finds a drink lowering next-night sleep, and words it plainly", () => {
    const { patterns } = findPatterns(data({ wineEffect: -8 }));
    const p = patterns.find((x) => x.key === "tag:Alcohol" && x.outcome === "sleep")!;
    expect(p).toBeDefined();
    expect(p.diff).toBeLessThan(-6);
    expect(p.good).toBe(false);
    expect(patternLine(p)).toMatch(/^When you have a drink, your sleep score the next night runs \d+ points lower \(12 days vs 48\)\.$/);
  });
  it("shows nothing when there's no real difference", () => {
    const { patterns } = findPatterns(data({ wineEffect: 0 }));
    expect(patterns.filter((p) => p.key === "tag:Alcohol")).toHaveLength(0);
  });
  it("doesn't blame a tag for what the cycle does", () => {
    // Every drink falls in the luteal phase, where sleep is lower anyway; the drink itself does nothing.
    const { patterns } = findPatterns(data({ wineEffect: 0, lutealEffect: -8, wineInLuteal: true }));
    expect(patterns.filter((p) => p.key === "tag:Alcohol" && p.outcome === "sleep")).toHaveLength(0);
  });
  it("notes when a tag is riding along with a stronger one", () => {
    const d = data({ wineEffect: -8 });
    // Social on every drinking day plus a few others; it does nothing itself.
    const wineDays = new Set(d.tags.filter((t) => t.name === "Alcohol").map((t) => t.date));
    for (const [i, day] of days.entries()) if (wineDays.has(day) || i % 13 === 1) d.tags.push({ date: day, name: "Social" });
    const { patterns } = findPatterns(d);
    const social = patterns.find((p) => p.key === "tag:Social" && p.outcome === "sleep");
    expect(social?.alongside).toBe("Alcohol");
    expect(patterns.find((p) => p.key === "tag:Alcohol" && p.outcome === "sleep")?.alongside).toBeUndefined();
  });
  it("tracks how many more days each thing needs", () => {
    const d = data({ wineEffect: 0 });
    d.tags.push({ date: days[3], name: "Sauna", amount: 20 });
    const { tracking } = findPatterns(d);
    expect(tracking.find((t) => t.key === "tag:Sauna")).toMatchObject({ days: 1, needed: 3 });
  });
  it("lines weight up with the next morning, against the trend", () => {
    const w = [140, 140, 140, 141.2].map((lb, i) => ({ date: addDays("2026-12-01", i), lb }));
    const o = outcomeByDay([], w);
    expect(o.weight.get("2026-12-03")).toBeCloseTo(1.2, 1);
  });

  it("words the headline plainly and keeps the dots for the chart", () => {
    const p = { key: "tag:Alcohol", label: "Alcohol", kind: "tag" as const, outcome: "sleep" as const, diff: -9, nWith: 16, nWithout: 67, strength: -4, good: false, values: { with: [-9], without: [0] } };
    expect(plateLine(p)).toEqual({ lead: "On days with alcohol, your sleep score the next night runs", em: "9 points lower", tail: "." });
    expect(plateLine({ ...p, outcome: "weight", diff: 0.6, good: null }).tail).toBe(", mostly water.");
    expect(plateLine({ ...p, key: "pair:Sauna+Meditation", label: "Sauna + Meditation", kind: "pair", diff: 7 }).lead).toContain("sauna and meditation together");
  });
});
