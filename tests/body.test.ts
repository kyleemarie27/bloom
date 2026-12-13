import { describe, expect, it } from "vitest";
import { addDays } from "../shared/dates";
import {
  cleanBodyScan, dailyWeights, fatFreeLb, movingAverage, nextScanDue, rateLabel, scanDelta, trendSeries, weeklyRate,
  weightSummary, workingWeight, type WeightEntry,
} from "../shared/body";

const T = "2026-12-14";
/** One reading a day for `n` days ending T, from `f(i)` where i = 0 is the oldest. */
const series = (n: number, f: (i: number) => number): WeightEntry[] =>
  Array.from({ length: n }, (_, i) => ({ date: addDays(T, i - n + 1), lb: f(i) }));

describe("daily weights", () => {
  it("keeps the first reading of each day (a reading with no time counts as morning)", () => {
    const d = dailyWeights([
      { date: "2026-12-01", takenAt: "2026-12-01T19:00:00Z", lb: 141 },
      { date: "2026-12-01", takenAt: "2026-12-01T13:00:00Z", lb: 139.6 },
      { date: "2026-12-02", takenAt: "2026-12-02T14:00:00Z", lb: 140.4 },
      { date: "2026-12-02", takenAt: null, lb: 139.8 },
    ]);
    expect(d).toEqual([{ date: "2026-12-01", lb: 139.6 }, { date: "2026-12-02", lb: 139.8 }]);
  });
});

describe("7-day average", () => {
  it("averages the readings in the 7 days ending that day", () => {
    const e = series(10, (i) => 140 - i * 0.1);
    // Days 3..9 → 139.7 .. 139.1, mean 139.4
    expect(movingAverage(dailyWeights(e), T)).toBe(139.4);
  });

  it("needs 3 readings to trust the trend", () => {
    const e = [{ date: T, lb: 140 }, { date: addDays(T, -3), lb: 141 }];
    expect(movingAverage(dailyWeights(e), T)).toBeNull();
    expect(weightSummary(e, T).avg).toBeNull();
    expect(weightSummary(e, T).last).toEqual({ date: T, lb: 140 });
  });

  it("gives the chart a reading and an average for every day, with gaps as nulls", () => {
    const e = [{ date: "2026-12-01", lb: 140 }, { date: "2026-12-03", lb: 139 }];
    const s = trendSeries(e, "2026-12-01", "2026-12-03");
    expect(s.map((p) => p.lb)).toEqual([140, null, 139]);
    expect(s.map((p) => p.avg)).toEqual([null, null, 139.5]);
  });
});

describe("weekly rate (14-day trend)", () => {
  it("reads a steady 0.3 lb a week loss exactly", () => {
    expect(weeklyRate(series(14, (i) => 140 - (0.3 / 7) * i), T)).toBe(0.3);
  });

  it("reads a gain as negative", () => {
    expect(weeklyRate(series(14, (i) => 138 + (0.5 / 7) * i), T)).toBe(-0.5);
  });

  it("sees through daily water swings", () => {
    // 0.5 lb/week down, with ±1 lb alternating noise.
    const noisy = series(14, (i) => 140 - (0.5 / 7) * i + (i % 2 ? 1 : -1));
    expect(weeklyRate(noisy, T)).toBeCloseTo(0.5, 0);
  });

  it("only uses the last 14 days", () => {
    const old = series(30, (i) => (i < 16 ? 150 - i : 140));
    expect(weeklyRate(old, T)).toBe(0);
  });

  it("needs 4 readings spread over at least a week", () => {
    expect(weeklyRate(series(3, () => 140), T)).toBeNull();
    expect(weeklyRate(series(6, (i) => 140 - i), T)).toBeNull();
    const sparse = [0, 4, 9, 13].map((k) => ({ date: addDays(T, -13 + k), lb: 140 - k * 0.05 }));
    expect(weeklyRate(sparse, T)).not.toBeNull();
  });

  it("labels the rate in plain words", () => {
    expect(rateLabel(0.3)).toBe("down about 0.3 lb a week");
    expect(rateLabel(-0.4)).toBe("up about 0.4 lb a week");
    expect(rateLabel(0.04)).toBe("steady");
    expect(rateLabel(null)).toBeNull();
  });
});

describe("DEXA scans", () => {
  const scan = { date: "2026-09-01", provider: "BodySpec", bodyFatPct: 26.4, totalLb: 140.2, fatLb: 37, leanLb: 98.1, bmcLb: 5.1, visceralLb: 0.4, bmd: 1.21, boneT: 0.8, boneZ: 0.9 };

  it("keeps sane numbers and drops impossible ones", () => {
    const s = cleanBodyScan({ ...scan, bodyFatPct: 260, regions: { arms: 25.1, legs: 31, junk: 4, agRatio: 0.72 } })!;
    expect(s.bodyFatPct).toBe(26.4); // filled back from fat ÷ total
    expect(s.regions).toEqual({ arms: 25.1, legs: 31, agRatio: 0.72 });
    expect(cleanBodyScan({ date: "2026-09-01" })).toBeNull();
    expect(cleanBodyScan({ ...scan, date: "not a date" })).toBeNull();
  });

  it("uses fat-free mass (lean + bone) for the floors", () => {
    expect(fatFreeLb(cleanBodyScan(scan)!)).toBe(103.2);
    expect(fatFreeLb(cleanBodyScan({ date: "2026-09-01", totalLb: 140, fatLb: 36 })!)).toBe(104);
  });

  it("shows change since the last scan", () => {
    const a = cleanBodyScan(scan)!;
    const b = cleanBodyScan({ ...scan, date: "2026-12-01", bodyFatPct: 25.1, leanLb: 99.0, fatLb: 35.2, boneZ: 0.9 })!;
    expect(scanDelta(b, a)).toEqual({ bodyFatPct: -1.3, leanLb: 0.9, fatLb: -1.8, visceralLb: 0, boneZ: 0 });
    expect(scanDelta(a, null)).toBeNull();
  });

  it("sets the next scan from the cadence, and pauses it in pregnancy", () => {
    const s = [cleanBodyScan(scan)!];
    expect(nextScanDue(s, 3, false)).toBe("2026-12-01");
    expect(nextScanDue(s, 3, true)).toBeNull();
    expect(nextScanDue([], 3, false)).toBeNull();
  });
});

describe("workingWeight", () => {
  it("plans from one recent weigh-in until the average exists, then the average", () => {
    const T = "2026-12-13";
    expect(workingWeight(weightSummary([{ date: "2026-12-12", lb: 141 } as WeightEntry], T), T)).toBe(141);
    expect(workingWeight(weightSummary([{ date: "2026-11-01", lb: 141 } as WeightEntry], T), T)).toBeNull();
    const many = ["2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"].map((date, i) => ({ date, lb: 140 + i }) as WeightEntry);
    const s = weightSummary(many, T);
    expect(s.avg).not.toBeNull();
    expect(workingWeight(s, T)).toBe(s.avg);
  });
});
