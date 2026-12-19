import { describe, expect, it } from "vitest";
import { addDays } from "../shared/dates";
import { BEFORE_EARLY_END, OURA_STUDY, OURA_STUDY_PROMPT, ouraVsStudy, TYPICAL, typicalDirection } from "../shared/ouraStudy";
import type { WearableDay } from "../shared/wearable";

const DUE = "2027-08-14"; // LMP 2026-11-07
const LMP = "2026-11-07";

describe("Oura study facts", () => {
  it("carry the paper's sample sizes and headline figures", () => {
    expect(OURA_STUDY.sample).toMatchObject({ pregnancies: 10318, term: 5039, preterm: 324, endedBefore20Weeks: 4955 });
    expect(TYPICAL.temp).toContain("+0.3 °C");
    expect(TYPICAL.hr).toContain("+10 bpm");
    expect(TYPICAL.hrv).toContain("15 ms");
    expect(BEFORE_EARLY_END.changes.join(" ")).toContain("steps and HRV did not differ");
  });
  it("the prompt tells Claude never to predict a loss and to quote only these figures", () => {
    expect(OURA_STUDY_PROMPT).toContain("Never predict or imply a loss");
    expect(OURA_STUDY_PROMPT).toContain("Quote only these figures");
  });
});

describe("typical direction by week", () => {
  it("follows the study's course", () => {
    expect(typicalDirection("temp", 6)).toBe("rising");
    expect(typicalDirection("temp", 9)).toBe("near its peak");
    expect(typicalDirection("temp", 14)).toBe("falling");
    expect(typicalDirection("resp", 20)).toBe("steady");
    expect(typicalDirection("hr", 4)).toBe("rising");
    expect(typicalDirection("hr", 7)).toBe("steady");
    expect(typicalDirection("hr", 20)).toBe("rising");
    expect(typicalDirection("hr", 33)).toBe("near its peak");
    expect(typicalDirection("hrv", 20)).toBe("falling");
  });
});

describe("her nights against the study", () => {
  const nights: WearableDay[] = Array.from({ length: 70 }, (_, i) => {
    const date = addDays("2026-10-10", i);
    const pregnant = date >= LMP;
    return { date, tempDev: pregnant ? 0.3 : 0, rhr: pregnant ? 58 : 54, hrv: 45, respRate: pregnant ? 15.2 : 14.6 };
  });
  it("compares the last 7 nights with her own pre-pregnancy average", () => {
    const r = ouraVsStudy(nights, DUE, "2026-12-18")!;
    expect(r.week).toBe(5);
    const hr = r.vitals.find((v) => v.metric === "hr")!;
    expect(hr).toMatchObject({ beforePregnancy: 54, last7Nights: 58, change: 4, typicalNow: "steady" });
    const resp = r.vitals.find((v) => v.metric === "resp")!;
    expect(resp).toMatchObject({ beforePregnancy: 14.6, last7Nights: 15.2, change: 0.6, typicalNow: "rising" });
    expect(r.vitals.find((v) => v.metric === "steps")).toBeUndefined();
    expect(r.nightWatch).toBe("steady");
  });
  it("is off when not pregnant or the pregnancy ended", () => {
    expect(ouraVsStudy(nights, null, "2026-12-18")).toBeNull();
    expect(ouraVsStudy(nights, DUE, "2026-12-18", true)).toBeNull();
  });
});
