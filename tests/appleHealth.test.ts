import { describe, expect, it } from "vitest";
import { fromHealthWorkout, parseHealthTime, readHealthImport } from "../shared/appleHealth";
import { addWorkout, type Workout } from "../shared/workouts";

describe("Apple Health workouts", () => {
  it("reads the phone's local day, not UTC's", () => {
    expect(parseHealthTime("2026-12-05T21:30:00-08:00")).toMatchObject({ day: "2026-12-05", ms: Date.parse("2026-12-06T05:30:00Z") });
    expect(parseHealthTime("2026-12-05 21:30:00 -0800")?.ms).toBe(Date.parse("2026-12-06T05:30:00Z"));
    expect(parseHealthTime("Dec 5, 2026 at 9:30 PM")?.day).toBe("2026-12-05");
  });

  it("turns a Ladder session from the Shortcut into a strength workout", () => {
    const w = fromHealthWorkout({ type: "Traditional Strength Training", start: "2026-12-05T07:02:00-08:00", end: "2026-12-05T07:47:30-08:00", kcal: "212 kcal" });
    expect(w).toMatchObject({ date: "2026-12-05", type: "strength", minutes: 46, kcal: 212, source: "health", startAt: "2026-12-05T15:02:00.000Z" });
    expect((w as Workout).externalId).toBe("health:2026-12-05T15:02:00.000Z/strength");
  });

  it("reads Health Auto Export's format, seconds and kJ included", () => {
    const { workouts, skipped } = readHealthImport({ data: { workouts: [
      { id: "A1", name: "Yoga", start: "2026-12-03 18:00:00 -0800", duration: 3600, activeEnergyBurned: { qty: 836.8, units: "kJ" } },
      { id: "A2", name: "Hiking", start: "2026-12-04 09:00:00 -0800", end: "2026-12-04 11:30:00 -0800" },
      { name: "Walking" },
    ] } });
    expect(workouts.map((w) => [w.type, w.minutes, w.kcal, w.externalId])).toEqual([["yoga", 60, 200, "health:A1"], ["hike", 150, null, "health:A2"]]);
    expect(skipped).toHaveLength(1);
  });

  it("takes one workout, a list, or {workouts}", () => {
    const one = { type: "Running", start: "2026-12-02T06:00:00Z", minutes: 30 };
    expect(readHealthImport(one).workouts).toHaveLength(1);
    expect(readHealthImport([one, one]).workouts).toHaveLength(2);
    expect(readHealthImport({ workouts: [one] }).workouts[0]).toMatchObject({ type: "cardio", minutes: 30 });
    expect(readHealthImport(null).workouts).toHaveLength(0);
  });

  it("merges with Oura's copy of the same session and keeps the first device's numbers", () => {
    const oura: Workout = { id: 1, date: "2026-12-05", type: "strength", minutes: 44, kcal: 190, startAt: "2026-12-05T15:05:00Z", source: "oura", externalId: "oura:x" };
    const health = fromHealthWorkout({ type: "Functional Strength Training", start: "2026-12-05T07:02:00-08:00", end: "2026-12-05T07:48:00-08:00", kcal: 212 }) as Workout;
    const r = addWorkout([oura], health);
    expect(r.merged).toBe(true);
    expect(r.saved).toMatchObject({ source: "oura+health", minutes: 44, externalId: "oura:x" });
    // A strength session an hour later is a second session, not a duplicate.
    const later = { ...health, startAt: "2026-12-05T16:30:00Z", externalId: "health:later" };
    expect(addWorkout([oura], later).merged).toBe(false);
  });
});

describe("Waking Up sessions sent by the Shortcut", () => {
  it("arrive as Meditation with their minutes", async () => {
    const { readHealthImport } = await import("../shared/appleHealth");
    const r = readHealthImport({ type: "Mindful", start: "2026-12-07T07:00:00-08:00", end: "2026-12-07T07:20:00-08:00" });
    expect(r.workouts).toHaveLength(0);
    expect(r.tags).toEqual([expect.objectContaining({ date: "2026-12-07", name: "Meditation", amount: 20, source: "health" })]);
  });
});

describe("Health Auto Export", () => {
  it("sends Waking Up's mindful minutes as a metric, and workouts alongside", async () => {
    const { readHealthImport } = await import("../shared/appleHealth");
    const r = readHealthImport({ data: {
      metrics: [{ name: "mindful_minutes", units: "min", data: [{ date: "2026-12-07 07:00:00 -0800", qty: 15 }] }, { name: "step_count", data: [{ date: "2026-12-07 00:00:00 -0800", qty: 9000 }] }],
      workouts: [{ id: "x1", name: "Stair Stepper", start: "2026-12-06 08:00:00 -0800", end: "2026-12-06 08:30:00 -0800" }],
    } });
    expect(r.tags).toEqual([expect.objectContaining({ date: "2026-12-07", name: "Meditation", amount: 15 })]);
    expect(r.workouts).toEqual([expect.objectContaining({ date: "2026-12-06", type: "cardio", minutes: 30 })]);
    expect(r.skipped).toEqual([]);
  });
  it("is fine with metrics only", async () => {
    const { readHealthImport } = await import("../shared/appleHealth");
    const r = readHealthImport({ data: { metrics: [{ name: "mindful_minutes", data: [{ date: "2026-12-07 21:00:00 -0800", qty: 10 }] }] } });
    expect(r.tags).toHaveLength(1);
    expect(r.workouts).toHaveLength(0);
    expect(r.skipped).toEqual([]);
  });
});

describe("a Shortcut that sends dates as the phone writes them", () => {
  it("files the session on the right day with its minutes", async () => {
    const { readHealthImport, parseHealthTime } = await import("../shared/appleHealth");
    expect(parseHealthTime("Dec 7, 2026 at 7:05 PM")?.day).toBe("2026-12-07");
    expect(parseHealthTime("December 31, 2026 at 12:10 AM")?.day).toBe("2026-12-31");
    const r = readHealthImport({ type: "Mindful", start: "Dec 7, 2026 at 7:00 AM", end: "Dec 7, 2026 at 7:20 AM" });
    expect(r.tags).toEqual([expect.objectContaining({ date: "2026-12-07", name: "Meditation", amount: 20 })]);
  });
});

describe("Ladder sessions from the Shortcut", () => {
  it("count as strength even when Health only calls them a workout", async () => {
    const { fromHealthWorkout } = await import("../shared/appleHealth");
    expect(fromHealthWorkout({ type: "Workout", source: "Ladder", start: "Dec 7, 2026 at 7:00 AM", end: "Dec 7, 2026 at 7:40 AM" })).toMatchObject({ type: "strength", minutes: 40, date: "2026-12-07" });
    expect(fromHealthWorkout({ type: "Traditional Strength Training", source: "Ladder", start: "Dec 7, 2026 at 7:00 AM" })).toMatchObject({ type: "strength" });
  });
});
