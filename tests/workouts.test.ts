import { describe, expect, it } from "vitest";
import {
  activityBurn, addWorkout, classifyActivity, countsTowardGoal, DEFAULT_ACTIVITY_GOALS, sameSession, weekProgress, weekStart,
  type Workout,
} from "../shared/workouts";

const quick = (date: string, type: Workout["type"], minutes = 45): Workout => ({ date, type, minutes, kcal: null, source: "manual" });
const oura = (date: string, type: Workout["type"], startAt: string, id: string, extra: Partial<Workout> = {}): Workout => ({
  date, type, minutes: 52, kcal: 310, startAt, label: "strength_training", source: "oura", externalId: id, ...extra,
});

describe("classifying activities", () => {
  it("maps source names to types", () => {
    expect(classifyActivity("strength_training")).toBe("strength");
    expect(classifyActivity("weightLifting")).toBe("strength");
    expect(classifyActivity("yoga")).toBe("yoga");
    expect(classifyActivity("hiking")).toBe("hike");
    expect(classifyActivity("walking")).toBe("walk");
    expect(classifyActivity("running")).toBe("cardio");
    expect(classifyActivity("cycling")).toBe("cardio");
    expect(classifyActivity("meditation")).toBe("other");
    expect(classifyActivity(null)).toBe("other");
  });
});

describe("a session seen twice is stored once", () => {
  it("merges a quick log with the same session from Oura, keeping Oura's numbers", () => {
    let list: Workout[] = [];
    list = addWorkout(list, quick("2026-12-02", "strength")).list;
    const r = addWorkout(list, oura("2026-12-02", "strength", "2026-12-02T15:05:00Z", "o1"));
    expect(r.merged).toBe(true);
    expect(r.list).toHaveLength(1);
    expect(r.saved).toMatchObject({ minutes: 52, kcal: 310, source: "manual+oura", externalId: "o1" });
  });

  it("doesn't duplicate when Oura sends the same session again", () => {
    const w = oura("2026-12-02", "yoga", "2026-12-02T13:00:00Z", "o2");
    const once = addWorkout([], w).list;
    const twice = addWorkout(once, { ...w, kcal: 120 });
    expect(twice.list).toHaveLength(1);
  });

  it("keeps two real sessions apart", () => {
    const a = oura("2026-12-02", "cardio", "2026-12-02T07:00:00Z", "a");
    const b = oura("2026-12-02", "cardio", "2026-12-02T18:00:00Z", "b");
    expect(sameSession(a, b)).toBe(false);
    expect(sameSession(a, { ...b, externalId: null, source: "health", startAt: "2026-12-02T07:20:00Z" })).toBe(true);
    expect(sameSession(quick("2026-12-02", "yoga"), quick("2026-12-02", "strength"))).toBe(false);
    expect(sameSession(quick("2026-12-02", "yoga"), quick("2026-12-03", "yoga"))).toBe(false);
  });
});

describe("weekly movement goals", () => {
  // Sun Nov 29 – Sat Dec 5, 2026
  const week: Workout[] = [
    quick("2026-11-30", "strength"),
    quick("2026-12-02", "strength", 20),
    quick("2026-12-03", "walk", 60),
    quick("2026-12-03", "walk", 40),
    quick("2026-12-04", "hike", 90),
    quick("2026-12-06", "yoga"), // next week
  ];

  it("weeks start on Sunday", () => {
    expect(weekStart("2026-12-04")).toBe("2026-11-29");
    expect(weekStart("2026-11-29")).toBe("2026-11-29");
  });

  it("counts strength, yoga and cardio or a hike, with no minimum length", () => {
    const p = weekProgress(week, DEFAULT_ACTIVITY_GOALS, "2026-12-04");
    expect(p.goals).toEqual([
      { kind: "strength", done: 2, target: 2, hit: true },
      { kind: "yoga", done: 0, target: 1, hit: false },
      { kind: "cardio_hike", done: 1, target: 1, hit: true },
    ]);
    expect(p.hit).toBe(2);
    expect(p.total).toBe(3);
  });

  it("never counts a walk toward a goal", () => {
    expect(countsTowardGoal("walk")).toBe(false);
    expect(countsTowardGoal("other")).toBe(false);
    const onlyWalks = [quick("2026-11-29", "walk"), quick("2026-11-30", "walk", 120), quick("2026-12-01", "walk")];
    expect(weekProgress(onlyWalks, DEFAULT_ACTIVITY_GOALS, "2026-12-01").hit).toBe(0);
  });
});

describe("activity burn", () => {
  it("adds walks to the calories burned when there's no Oura number", () => {
    const day = [quick("2026-12-03", "walk", 60), quick("2026-12-03", "strength", 30)];
    expect(activityBurn("2026-12-03", day, null)).toEqual({ kcal: 60 * 4 + 30 * 5, from: "workouts" });
    expect(activityBurn("2026-12-03", [quick("2026-12-03", "walk", 60)], null).kcal).toBeGreaterThan(0);
  });

  it("uses Oura's active calories alone when it has the day (it already includes walks and workouts)", () => {
    const day = [quick("2026-12-03", "walk", 60), { ...quick("2026-12-03", "strength"), kcal: 300 }];
    expect(activityBurn("2026-12-03", day, 520)).toEqual({ kcal: 520, from: "oura" });
  });
});

describe("a resync that reads a session's type differently", () => {
  it("updates the one row instead of adding a second", () => {
    const old = { id: 1, date: "2026-12-03", type: "cardio" as const, minutes: 30, kcal: 90, source: "oura", externalId: "oura:w1" };
    const r = addWorkout([old], { ...old, id: undefined, type: "walk" });
    expect(r.merged).toBe(true);
    expect(r.list).toHaveLength(1);
    expect(r.saved.type).toBe("walk");
  });
});
