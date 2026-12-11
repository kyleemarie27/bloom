import { describe, expect, it } from "vitest";
import { pregMovement, type Workout } from "../shared/workouts";

const w = (date: string, type: Workout["type"], minutes: number | null): Workout => ({ date, type, minutes, kcal: null, source: "manual" });

// 2026-12-13 is a Sunday; the week runs Sun 13 to Sat 19.
describe("pregMovement", () => {
  it("counts minutes from every session, walks included, within the week", () => {
    const m = pregMovement([w("2026-12-12", "cardio", 60), w("2026-12-13", "walk", 30), w("2026-12-15", "strength", 40), w("2026-12-16", "other", 20)], "2026-12-16");
    expect(m.minutes).toBe(90);
    expect(m.target).toBe(150);
    expect(m.hit).toBe(false);
  });

  it("is hit at 150 minutes and doesn't count sessions after today", () => {
    const m = pregMovement([w("2026-12-14", "hike", 100), w("2026-12-15", "yoga", 50), w("2026-12-18", "cardio", 60)], "2026-12-15");
    expect(m.minutes).toBe(150);
    expect(m.hit).toBe(true);
  });

  it("tracks strength and yoga as extras and doesn't guess length for untimed sessions", () => {
    const m = pregMovement([w("2026-12-14", "strength", null), w("2026-12-16", "strength", 30), w("2026-12-16", "yoga", null)], "2026-12-17");
    expect(m.minutes).toBe(30);
    expect(m.untimed).toBe(2);
    expect(m.extras).toEqual([
      { kind: "strength", done: 2, target: 2, hit: true },
      { kind: "yoga", done: 1, target: 1, hit: true },
    ]);
  });
});
