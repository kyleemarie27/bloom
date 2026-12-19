import { describe, expect, it } from "vitest";
import { periodMean, rollingMean, type WearableDay } from "../shared/wearable";

const day = (date: string, hrv: number | null): WearableDay => ({ date, tempDev: null, rhr: null, hrv });

describe("rollingMean", () => {
  const days = [day("2026-12-01", 40), day("2026-12-02", 50), day("2026-12-03", 60), day("2026-12-05", 30)];
  const dates = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"];
  it("averages the nights with data in the trailing window, and waits for enough nights", () => {
    expect(rollingMean(days, (d) => d.hrv, dates, 7, 3)).toEqual([null, null, 50, 50, 45]);
  });
  it("skips missing nights instead of counting them as zero", () => {
    expect(rollingMean([day("2026-12-01", 40), day("2026-12-02", null), day("2026-12-03", 60)], (d) => d.hrv, ["2026-12-03"], 3, 2)).toEqual([50]);
  });
});

describe("periodMean", () => {
  it("averages a date range, or gives null without enough nights", () => {
    const days = Array.from({ length: 6 }, (_, i) => day(`2026-11-0${i + 1}`, 40 + i));
    expect(periodMean(days, (d) => d.hrv, "2026-11-01", "2026-11-06")).toBeCloseTo(42.5);
    expect(periodMean(days, (d) => d.hrv, "2026-11-01", "2026-11-03")).toBeNull();
  });
});
