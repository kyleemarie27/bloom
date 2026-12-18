import { describe, expect, it } from "vitest";
import { addDays } from "../shared/dates";
import { nightWatch, WATCH_FROM_DAY, WATCH_TO_DAY } from "../shared/nightwatch";
import type { WearableDay } from "../shared/wearable";

const TODAY = "2027-01-10";
const GA = 50; // 7w 1d

/** 14 nights ending today. `f(i)` gives the night's values, i = 0 for today, 13 for 13 days ago. */
function nights(f: (i: number) => Partial<WearableDay>): WearableDay[] {
  return Array.from({ length: 14 }, (_, i) => ({
    date: addDays(TODAY, -i), tempDev: null, rhr: null, hrv: null, ...f(i),
  }));
}
// Small night-to-night wobble so the reference week has a realistic spread.
const wobble = (i: number, size: number) => ((i * 7) % 3 - 1) * size;
const steady = (i: number) => ({ tempDev: 0.4 + wobble(i, 0.03), respRate: 15 + wobble(i, 0.1), avgHr: 66 + wobble(i, 0.5) });

describe("night watch", () => {
  it("is off outside weeks 5 to 10, and when not pregnant", () => {
    const d = nights(steady);
    expect(nightWatch(d, TODAY, null)).toEqual({ status: "off", reason: "not-pregnant" });
    expect(nightWatch(d, TODAY, WATCH_FROM_DAY - 1)).toEqual({ status: "off", reason: "too-early" });
    expect(nightWatch(d, TODAY, WATCH_TO_DAY + 1)).toEqual({ status: "off", reason: "past-window" });
    expect(nightWatch(d, TODAY, WATCH_FROM_DAY).status).toBe("steady");
    expect(nightWatch(d, TODAY, WATCH_TO_DAY).status).toBe("steady");
  });

  it("stays steady when the nights hold or keep climbing", () => {
    expect(nightWatch(nights(steady), TODAY, GA).status).toBe("steady");
    const climbing = nights((i) => ({ tempDev: 0.6 - i * 0.02, respRate: 15.5 - i * 0.05, avgHr: 68 - i * 0.2 }));
    expect(nightWatch(climbing, TODAY, GA).status).toBe("steady");
  });

  it("notices when two signals ease down together over the last 4 nights", () => {
    const d = nights((i) => (i < 4 ? { ...steady(i), tempDev: 0.15, respRate: 14.4 } : steady(i)));
    const w = nightWatch(d, TODAY, GA);
    expect(w.status).toBe("dip");
    if (w.status !== "dip") return;
    expect(w.down).toEqual(["temp", "resp"]);
    expect(w.since).toBe(addDays(TODAY, -3));
    expect(w.reads.find((r) => r.signal === "temp")!.change).toBeCloseTo(-0.25, 2);
  });

  it("stays quiet when only one signal dips (one alone is ordinary noise)", () => {
    const d = nights((i) => (i < 4 ? { ...steady(i), tempDev: 0.0 } : steady(i)));
    const w = nightWatch(d, TODAY, GA);
    expect(w.status).toBe("steady");
    if (w.status === "steady") expect(w.reads.find((r) => r.signal === "temp")!.down).toBe(true);
  });

  it("ignores drops smaller than the minimum step", () => {
    // Temperature 0.1 °C and breathing 0.2 lower: under 0.15 °C and 0.3 breaths/min.
    const d = nights((i) => ({ tempDev: i < 4 ? 0.3 : 0.4, respRate: i < 4 ? 14.8 : 15, avgHr: 66 }));
    expect(nightWatch(d, TODAY, GA).status).toBe("steady");
  });

  it("ignores a drop inside her own night-to-night spread", () => {
    // Reference nights swing ±0.4 °C and ±1 breath, so a 0.2 °C / 0.5 breath drop is within the noise.
    const noisy = (i: number) => ({ tempDev: 0.4 + (i % 2 ? 0.4 : -0.4), respRate: 15 + (i % 2 ? 1 : -1), avgHr: 66 + (i % 2 ? 4 : -4) });
    const d = nights((i) => (i < 4 ? { tempDev: 0.2, respRate: 14.5, avgHr: 64 } : noisy(i)));
    expect(nightWatch(d, TODAY, GA).status).toBe("steady");
  });

  it("needs 3 of the last 4 nights below the reference week, so one bad night can't trigger it", () => {
    const d = nights((i) => (i === 0 ? { tempDev: -0.8, respRate: 12, avgHr: 58 } : steady(i)));
    expect(nightWatch(d, TODAY, GA).status).toBe("steady");
  });

  it("says when there isn't enough data instead of guessing", () => {
    const sparse = nights((i) => (i % 3 === 0 ? steady(i) : {}));
    expect(nightWatch(sparse, TODAY, GA).status).toBe("not-enough");
    // Temperature only (no breathing or heart rate yet): one signal can't make a dip.
    const tempOnly = nights((i) => ({ tempDev: i < 4 ? 0 : 0.4 }));
    expect(nightWatch(tempOnly, TODAY, GA).status).toBe("not-enough");
  });

  it("can still find a dip from two signals when the third is missing", () => {
    const d = nights((i) => ({ tempDev: i < 4 ? 0.1 : 0.4 + wobble(i, 0.03), respRate: null, avgHr: i < 4 ? 62 : 66 + wobble(i, 0.5) }));
    const w = nightWatch(d, TODAY, GA);
    expect(w.status).toBe("dip");
    if (w.status === "dip") expect(w.down).toEqual(["temp", "hr"]);
  });
});
