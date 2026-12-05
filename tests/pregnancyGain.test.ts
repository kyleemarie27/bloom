import { describe, expect, it } from "vitest";
import { addDays } from "../shared/dates";
import { bmi, bmiClass, gainBand, gainStatus, prePregnancyWeight } from "../shared/pregnancyGain";

const w = (date: string, lb: number) => ({ date, lb, takenAt: null, source: "manual" });
/** 30 days at 135 lb before the positive test on Jan 10, then a steady gain of `perWeek` from Jan 10. */
function series(perWeek: number, weeks: number) {
  const out = Array.from({ length: 30 }, (_, i) => w(addDays("2026-12-11", i), 135));
  for (let d = 0; d <= weeks * 7; d++) out.push(w(addDays("2027-01-10", d), Math.round((135 + (perWeek * d) / 7) * 10) / 10));
  return out;
}

describe("the weight-gain range (IOM 2009)", () => {
  it("classifies pre-pregnancy BMI", () => {
    expect(bmi(135, 65)).toBe(22.5);
    expect(bmiClass(22.5)).toBe("normal");
    expect(bmiClass(18.4)).toBe("under");
    expect(bmiClass(27)).toBe("over");
    expect(bmiClass(31)).toBe("obese");
  });

  it("ramps 1.1–4.4 lb through the first trimester, then adds the weekly rate", () => {
    expect(gainBand(13, "normal")).toEqual([1.1, 4.4]);
    expect(gainBand(20, "normal")).toEqual([6.7, 11.4]);
    expect(gainBand(40, "normal")).toEqual([22.7, 31.4]);
    expect(gainBand(40, "obese")[1]).toBeLessThanOrEqual(20);
    expect(gainBand(40, "under")[0]).toBeGreaterThan(gainBand(40, "normal")[0]);
  });

  it("takes pre-pregnancy weight from the 30 days before the positive test", () => {
    expect(prePregnancyWeight(series(0, 0), "2027-01-10")).toBe(135);
    expect(prePregnancyWeight([], "2027-01-10")).toBeNull();
  });
});

describe("gain status and the calorie nudge", () => {
  // Positive test Jan 10 at about 4 weeks pregnant; week = 4 + weeks since.
  it("is on track at 0.9 lb a week in the second trimester, with no nudge", () => {
    const s = gainStatus(series(0.45, 12), addDays("2027-01-10", 84), 16, "2027-01-10", 65)!;
    expect(s.status).toBe("on_track");
    expect(s.nudgeKcal).toBe(0);
    expect(s.line).toMatch(/right in the typical range for week 16/);
  });

  it("adds food when gain is under the range (from week 10), and trims the extra when it's over", () => {
    const under = gainStatus(series(0, 16), addDays("2027-01-10", 112), 20, "2027-01-10", 65)!;
    expect(under.status).toBe("under");
    expect(under.nudgeKcal).toBe(150);
    expect(under.far).toBe(true);
    expect(under.line).toMatch(/Worth mentioning at your next appointment/);
    const over = gainStatus(series(2, 16), addDays("2027-01-10", 112), 20, "2027-01-10", 65)!;
    expect(over.status).toBe("over");
    expect(over.nudgeKcal).toBe(-150);
  });

  it("doesn't push food early on, when a dip with nausea is common", () => {
    const early = gainStatus(series(-0.5, 3), addDays("2027-01-10", 21), 7, "2027-01-10", 65)!;
    expect(early.status).toBe("under");
    expect(early.nudgeKcal).toBe(0);
  });

  it("uses the normal-BMI range until her height is in Settings", () => {
    const s = gainStatus(series(0.9, 12), addDays("2027-01-10", 84), 16, "2027-01-10", null)!;
    expect(s.heightKnown).toBe(false);
    expect(s.bmiClass).toBe("normal");
  });
});
