import { describe, expect, it, vi } from "vitest";
import type { Workout } from "../shared/workouts";

/** An in-memory workouts table, enough for saveWorkout's SELECT / INSERT / UPDATE. */
const table: (Workout & { id: number })[] = [];
vi.mock("../api/_lib/db", () => ({
  HttpError: class extends Error {},
  getPool: () => ({}),
  q: async (text: string, p: any[] = []) => {
    if (text.startsWith("SELECT")) return { rows: table.filter((w) => w.date === p[0] || (p[1] && w.externalId === p[1])).map((w) => ({ ...w })) };
    const row = { date: p[0], type: p[1], minutes: p[2], kcal: p[3], startAt: p[4], label: p[5], source: p[6], externalId: p[7] };
    if (text.startsWith("UPDATE")) {
      const i = table.findIndex((w) => w.id === p[9]);
      table[i] = { ...table[i], ...row };
      return { rows: [table[i]] };
    }
    const saved = { ...row, id: table.length + 1 };
    table.push(saved);
    return { rows: [saved] };
  },
}));

describe("a session seen twice is stored once (server)", () => {
  it("merges a quick log with Oura's copy, and Oura's repeat sync", async () => {
    const { saveWorkout, cleanWorkout } = await import("../api/_lib/body");
    const { fromOuraWorkout } = await import("../api/_lib/oura");
    await saveWorkout(cleanWorkout({ date: "2026-12-02", type: "strength", minutes: 45 }));
    const fromOura = fromOuraWorkout({
      id: "abc", day: "2026-12-02", activity: "strength_training", calories: 287.6,
      start_datetime: "2026-12-02T07:02:00-08:00", end_datetime: "2026-12-02T07:54:00-08:00",
    });
    expect(fromOura).toMatchObject({ type: "strength", minutes: 52, kcal: 288, externalId: "oura:abc" });
    const first = await saveWorkout(fromOura);
    const again = await saveWorkout({ ...fromOura, kcal: 290 });
    expect(first.merged).toBe(true);
    expect(again.merged).toBe(true);
    expect(table).toHaveLength(1);
    expect(table[0]).toMatchObject({ source: "manual+oura", minutes: 52, kcal: 290, externalId: "oura:abc" });
  });

  it("stores an Oura walk, which never counts toward a goal", async () => {
    const { saveWorkout } = await import("../api/_lib/body");
    const { fromOuraWorkout } = await import("../api/_lib/oura");
    const w = fromOuraWorkout({ id: "w1", day: "2026-12-03", activity: "walking", calories: 140, start_datetime: null, end_datetime: null });
    expect(w.type).toBe("walk");
    await saveWorkout(w);
    expect(table.find((x) => x.externalId === "oura:w1")?.type).toBe("walk");
  });
});

describe("Apple Health and Oura send the same session (server)", () => {
  it("stores it once, and resending either changes nothing", async () => {
    table.length = 0;
    const { saveWorkout } = await import("../api/_lib/body");
    const { fromOuraWorkout } = await import("../api/_lib/oura");
    const { readHealthImport } = await import("../shared/appleHealth");
    const health = readHealthImport({ type: "Traditional Strength Training", start: "2026-12-04T07:00:00-08:00", end: "2026-12-04T07:45:00-08:00" }).workouts[0];
    const oura = fromOuraWorkout({ id: "o9", day: "2026-12-04", activity: "strength_training", calories: 200, start_datetime: "2026-12-04T07:03:00-08:00", end_datetime: "2026-12-04T07:44:00-08:00" });
    await saveWorkout(health);
    await saveWorkout(oura);
    await saveWorkout(health);
    await saveWorkout(oura);
    expect(table).toHaveLength(1);
    expect(table[0]).toMatchObject({ source: "oura+health", minutes: 45, externalId: health.externalId });
  });
});

describe("Oura workout names", () => {
  it("go by Oura's activity first, so a walk with a label stays a walk", async () => {
    const { fromOuraWorkout } = await import("../api/_lib/oura");
    expect(fromOuraWorkout({ id: "a", day: "2026-12-03", activity: "walking", label: "Workout", calories: 90, start_datetime: null, end_datetime: null }).type).toBe("walk");
    expect(fromOuraWorkout({ id: "b", day: "2026-12-03", activity: "stairExercise", calories: 90, start_datetime: null, end_datetime: null }).type).toBe("cardio");
  });
  it("turn a meditation filed as a workout into a Meditation label", async () => {
    const { ouraMeditation } = await import("../api/_lib/oura");
    expect(ouraMeditation({ id: "m", day: "2026-12-03", activity: "meditation", calories: 5, start_datetime: "2026-12-03T07:00:00-08:00", end_datetime: "2026-12-03T07:12:00-08:00" }))
      .toMatchObject({ date: "2026-12-03", name: "Meditation", amount: 12, source: "oura" });
    expect(ouraMeditation({ id: "w", day: "2026-12-03", activity: "walking", calories: 5, start_datetime: null, end_datetime: null })).toBeNull();
  });
});
