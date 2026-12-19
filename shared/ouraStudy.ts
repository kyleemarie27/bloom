import { addDays, diffDays } from "./dates.js";
import { TERM_DAYS } from "./pregnancy.js";
import { nightWatch, type NightWatch } from "./nightwatch.js";
import { periodMean, type WearableDay } from "./wearable.js";

/**
 * What the large Oura pregnancy study found, as data Bloom's code and prompts can use. Code owns
 * these facts; Claude only puts them into words (CLAUDE.md rule 1). Every figure below is quoted
 * from the paper (abstract and results); nothing is extrapolated.
 *
 * Adaimi R, et al. Temporal Trajectories in Sleep, Temperature Trends, Cardiorespiratory, and
 * Activity Metrics Measured via Oura Ring During Pregnancy: Large-Scale Observational Analysis.
 * JMIR mHealth uHealth 2025;13:e80213. doi:10.2196/80213 (PMC12603580).
 */
export const OURA_STUDY = {
  cite: "Adaimi et al., JMIR mHealth and uHealth 2025 (Oura Ring, 10,318 pregnancies)",
  sample: { pregnancies: 10318, term: 5039, preterm: 324, endedBefore20Weeks: 4955, ages: "18-51" },
  baseline: "each person's own average over the 4 weeks before pregnancy started (first day of last period)",
  authors: "All authors work at Oura, and Oura funded the study.",
} as const;

export type StudyMetric = "temp" | "resp" | "hr" | "hrv" | "steps" | "sleep";

/** Typical course in pregnancies that went to term, in the study's words and numbers. */
export const TYPICAL: Record<StudyMetric, string> = {
  temp: "Rises sharply around conception, evident by week 4, peaks about +0.3 °C above baseline around week 9, then declines steadily, dipping below the pre-pregnancy level; a small +0.1 °C rise near birth.",
  resp: "Rises from the start of pregnancy, peaks around week 9, then declines and stabilizes through the second and third trimesters.",
  hr: "Rises from the start of pregnancy to a first peak at week 5, dips slightly around week 9, then keeps rising to a peak of about +10 bpm above baseline at week 32.",
  hrv: "Mirrors heart rate: falls through pregnancy, more than 15 ms below baseline at its lowest.",
  steps: "Falls in the first trimester, about 2,000 fewer steps a day around week 8; rebounds slightly mid-pregnancy, then falls again to more than 2,500 fewer near birth.",
  sleep: "First-trimester changes peak around week 9: about 30 min more in bed, 15 min more asleep and 15 min more awake than before pregnancy; settles in the second trimester.",
};

/** Which way each metric usually moves at a given week, from TYPICAL. */
export function typicalDirection(metric: StudyMetric, week: number): "rising" | "falling" | "near its peak" | "steady" | "near its low" {
  switch (metric) {
    case "temp": return week < 9 ? "rising" : week <= 10 ? "near its peak" : "falling";
    case "resp": return week < 9 ? "rising" : week <= 10 ? "near its peak" : week <= 14 ? "falling" : "steady";
    case "hr": return week < 5 ? "rising" : week <= 9 ? "steady" : week < 31 ? "rising" : "near its peak";
    case "hrv": return week < 31 ? "falling" : "near its low";
    case "steps": return week <= 8 ? "falling" : week <= 24 ? "steady" : "falling";
    case "sleep": return week < 9 ? "rising" : week <= 10 ? "near its peak" : "falling";
  }
}

/** Before pregnancies that ended early, compared with ongoing ones at the same week (group averages). */
export const BEFORE_EARLY_END = {
  window: "the 28 days before the pregnancy ended, against ongoing pregnancies at the same gestational age",
  changes: [
    "time in bed started falling about 2 weeks before (P<.001)",
    "total sleep started falling about 1 week before (P<.001)",
    "peak temperature trend fell about a week before (P<.001)",
    "breathing rate fell about a week before (P=.019)",
    "average heart rate fell a few days before (P=.005)",
    "awake time fell around the same time (P=.033)",
    "steps and HRV did not differ",
  ],
  inTheirWords: "Most signal deflections beginning approximately 7 days before the event.",
  caveats: [
    "These are group averages; the paper reports no accuracy for any one person.",
    "The authors call these findings preliminary and hypothesis-generating.",
    "Pregnancy end dates were self-reported, and the cause (miscarriage, ectopic, molar) was unknown.",
  ],
} as const;

/**
 * The fact sheet for prompts: what Claude may say about this study, and how. Shared by Ask (hers
 * and the partner's) and the daily read.
 */
export const OURA_STUDY_PROMPT = `
Oura pregnancy study ("ouraVsStudy" in the data compares her nights with it): ${OURA_STUDY.cite}; ${OURA_STUDY.sample.term} term, ${OURA_STUDY.sample.preterm} preterm, ${OURA_STUDY.sample.endedBefore20Weeks} ended before 20 weeks. Baseline = ${OURA_STUDY.baseline}. ${OURA_STUDY.authors}
Typical course in term pregnancies:
${(Object.keys(TYPICAL) as StudyMetric[]).map((k) => `- ${k}: ${TYPICAL[k]}`).join("\n")}
Before pregnancies that ended early (${BEFORE_EARLY_END.window}): ${BEFORE_EARLY_END.changes.join("; ")}. "${BEFORE_EARLY_END.inTheirWords}" ${BEFORE_EARLY_END.caveats.join(" ")}
How to use it:
- Quote only these figures; don't add numbers the study didn't report. Name the study when you use it.
- Compare her trend (7-night average vs her own pre-pregnancy average, and the direction the study saw at her week), not single nights.
- Never predict or imply a loss from her data. If her nights dipped ("nightWatch": "dip"), say it calmly: a group pattern, not a reading of her pregnancy; bleeding, cramping or pain means call her OB; otherwise wait and watch or ask at the next visit.
- When her numbers match the typical course, say so; it's reassuring and true.`;

export interface VitalVsStudy {
  metric: StudyMetric;
  unit: string;
  beforePregnancy: number | null;
  last7Nights: number | null;
  change: number | null;
  typicalNow: ReturnType<typeof typicalDirection>;
}

const PICK: Partial<Record<StudyMetric, { unit: string; pick: (d: WearableDay) => number | null | undefined; dp: number }>> = {
  temp: { unit: "°C vs Oura baseline", pick: (d) => d.tempDev, dp: 2 },
  resp: { unit: "breaths/min", pick: (d) => d.respRate, dp: 1 },
  hr: { unit: "bpm (lowest overnight)", pick: (d) => d.rhr, dp: 0 },
  hrv: { unit: "ms", pick: (d) => d.hrv, dp: 0 },
  steps: { unit: "steps/day", pick: (d) => d.steps, dp: 0 },
};

/**
 * Her Oura nights against the study: each metric's 7-night average next to her pre-pregnancy
 * average (the study's baseline) and the way the study saw it moving at her week, plus the night
 * watch. Null when she isn't pregnant.
 */
export function ouraVsStudy(days: WearableDay[], dueDate: string | null, today: string, ended = false): {
  week: number; vitals: VitalVsStudy[]; nightWatch: NightWatch["status"]; nightWatchDown?: string[];
} | null {
  if (!dueDate || ended) return null;
  const lmp = addDays(dueDate, -TERM_DAYS);
  const gaDay = diffDays(today, lmp);
  const week = Math.floor(gaDay / 7);
  const round = (v: number | null, dp: number) => (v == null ? null : Math.round(v * 10 ** dp) / 10 ** dp);
  const vitals = (Object.keys(PICK) as StudyMetric[]).map((metric) => {
    const { unit, pick, dp } = PICK[metric]!;
    const before = periodMean(days, pick, addDays(lmp, -28), addDays(lmp, -1));
    const last7 = periodMean(days, pick, addDays(today, -6), today, 3);
    return {
      metric, unit,
      beforePregnancy: round(before, dp),
      last7Nights: round(last7, dp),
      change: before != null && last7 != null ? round(last7 - before, dp) : null,
      typicalNow: typicalDirection(metric, week),
    };
  }).filter((v) => v.beforePregnancy != null || v.last7Nights != null);
  const w = nightWatch(days, today, gaDay);
  return { week, vitals, nightWatch: w.status, ...(w.status === "dip" ? { nightWatchDown: w.down } : {}) };
}
