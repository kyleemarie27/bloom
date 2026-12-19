import { dayItems, fiberTargetG, intakeByDay, totals, type Meal } from "../../shared/food";
import { tagAmount, type Tag } from "../../shared/tags";
import type { Workout } from "../../shared/workouts";
import { weightSummary, type BodyScan, type WeightEntry } from "../../shared/body";
import type { WearableDay } from "../../shared/wearable";
import { TARGET_RULES } from "../../shared/targets";
import type { GoalState } from "../../shared/goals";
import { patternLine, type Pattern } from "../../shared/insights";
import { energyBalance } from "../../shared/balance";
import { kgToLb } from "../../shared/units";
import type { TargetsView } from "./api";
import { PHASE_NAME, phaseFor, type CycleModel } from "../../shared/cycle";
import { addDays, diffDays } from "../../shared/dates";
import { healthChecks } from "../../shared/health";
import { patternFor } from "../../shared/patterns";
import { activePregnancy, gaLong, gestation, pregnancyFlags, standardSchedule } from "../../shared/pregnancy";
import { scansForAi, timelineForAi } from "../../shared/scans";
import { DEFAULT_WAIT_LIST, type DayLog, type LhTest, type Settings } from "../../shared/types";
import { waitListActive } from "./cycleToday";
import { ouraVsStudy } from "../../shared/ouraStudy";

/** A compact snapshot of the user's data for Ask Bloom (sent with each question). */
export function buildAskContext(model: CycleModel, logs: DayLog[], lhTests: LhTest[], settings: Settings, today: string) {
  const preg = activePregnancy(settings);
  if (preg) {
    const g = gestation(today, preg);
    const since = addDays(today, -14);
    return {
      pregnant: true,
      today,
      gestationalAge: gaLong(g),
      trimester: g.trimester,
      dueDate: preg.dueDate,
      dueDateFrom: preg.dueDateSource,
      scans: scansForAi(preg),
      // When scans measure off the period dates: gestationalAge above is the medical one.
      timelines: timelineForAi(today, preg),
      lastPeriod: preg.lmp,
      positiveTest: preg.positiveTestDate,
      recentDays: logs
        .filter((l) => l.date >= since)
        .map(({ date, symptoms, mood, notes, preg: p }) => ({ date, symptoms, mood, notes, ...p })),
      warningFlags: pregnancyFlags(logs, preg, today).map((f) => ({ level: f.level, title: f.title, date: f.date })),
      appointments: preg.appointments.map((a) => ({ date: a.date, title: a.title })),
      openQuestionsForDoctor: preg.questions.filter((q) => !q.done).map((q) => q.text),
      typicalScheduleNow: standardSchedule(preg).filter((s) => s.to >= today).slice(0, 4).map((s) => `${s.title} (weeks ${s.fromWeek}-${s.toWeek})`),
      averageCycleLengthBeforePregnancy: model.avgCycleLength,
      over35: !!settings.over35,
      // Her Oura nights against the Oura pregnancy study (shared/ouraStudy.ts): trend vs her own
      // pre-pregnancy average, the direction the study saw at her week, and the night watch.
      ouraVsStudy: ouraVsStudy(model.wearable, preg.dueDate, today, !!preg.ended),
    };
  }
  const info = phaseFor(today, model);
  const recentSince = addDays(today, -35);
  return {
    today,
    phase: PHASE_NAME[info.phase],
    cycleDay: info.cycleDay,
    dpo: info.dpo,
    fertileWindow: info.fertileStart ? `${info.fertileStart} to ${info.fertileEnd}` : null,
    ovulation: info.ovulation ? { date: info.ovulation, confirmed: info.ovulationConfirmed } : null,
    nextPeriodPredicted: info.nextPeriod,
    averages: {
      cycleLength: model.avgCycleLength,
      periodLength: model.avgPeriodLength,
      lutealLength: model.avgLutealLength,
      typicalOvulationCycleDay: model.typicalOvulationDay,
    },
    cycles: model.cycles.slice(-12).map((c) => ({
      start: c.start,
      length: c.length,
      periodDays: diffDays(c.periodEnd, c.start) + 1,
      ovulationCycleDay: diffDays(c.ovulation, c.start) + 1,
      ovulationSource: c.ovulationSource,
      ...(c.surgeStatus ? { lhSurgeStatus: c.surgeStatus } : {}),
      ...(c.failedSurges.length ? { surgesWithoutTemperatureRise: c.failedSurges } : {}),
      ...(c.ovulationDelayed ? { ovulationEstimateMovedLater: true } : {}),
      ...(c.lhBaseline !== null ? { lhBaseline: c.lhBaseline, lhSurgeLine: c.lhThreshold, surgeKind: c.surgeKind } : {}),
      ...(c.restart ? { restartAfterSputteredSurge: c.restart } : {}),
      // The cycle a pregnancy happened in (not a real cycle length), and the one that began with the loss.
      ...(c.pregnancy ? { pregnancyCycle: true } : {}),
      ...(c.firstAfterLoss ? { firstCycleAfterLoss: true } : {}),
    })),
    healthChecks: healthChecks(model, logs, lhTests, settings, today).map((c) => ({
      check: c.title, status: c.status, value: c.value, normal: c.range, summary: c.summary,
    })),
    patternAroundToday: patternFor(info, model, logs).tags.map((t) => `${t.label} (${t.cycles}/${t.of} cycles)`),
    recentDays: logs
      .filter((l) => l.date >= recentSince)
      .map(({ date, flow, intercourse, symptoms, mood, cervical_mucus, bbt, pregnancy_test, ovulation }) =>
        Object.fromEntries(Object.entries({ date, flow, intercourse, symptoms, mood, cervical_mucus, bbt, pregnancy_test, ovulation }).filter(([, v]) => v != null && v !== false && !(Array.isArray(v) && !v.length)))),
    recentLhTests: lhTests.filter((t) => t.date >= recentSince).map((t) => ({ date: t.date, time: t.taken_at, ratio: t.ratio, level: t.level })),
    tryingSince: settings.ttcSince ?? null,
    over35: !!settings.over35,
    // Her own list of things to skip from ovulation until her period (from her and her doctor).
    waitList: { items: settings.waitList ?? DEFAULT_WAIT_LIST, activeToday: waitListActive(info) },
    temperatureShiftThisCycle: info.cycle?.tempShift ?? null,
    ouraRecentNights: model.wearable.filter((w) => w.date >= addDays(today, -14)),
    firstCycleAfterPregnancyLoss: model.afterLoss && model.afterLoss.start === info.cycle?.start
      ? { day1: model.afterLoss.start, negativePregnancyTestSince: model.afterLoss.negativeTest, lhPeaksSetAsideBeforeNegativeTest: model.afterLoss.ignoredPeaks }
      : null,
  };
}

/**
 * Her body and habits, for Ask (main account only; the partner's Ask never gets this): today's food
 * against today's need and how the need is built, the last 14 days day by day (food, energy out,
 * Oura, labels, workouts, weigh-ins), her goals and modes, and the patterns Bloom has found. The
 * numbers are the app's own (shared/ engines and the server's targets), so Ask explains them rather
 * than inventing new ones.
 */
export function buildBodyContext(x: {
  today: string;
  meals: Meal[];
  tags: Tag[];
  workouts: Workout[];
  weights: WeightEntry[];
  wearable: WearableDay[];
  targets: TargetsView | null;
  goalInfo: GoalState | null;
  scans: BodyScan[];
  patterns: Pattern[];
  pregnant: boolean;
}) {
  const { today } = x;
  const t = x.targets?.today?.inputs ?? null;
  const outByDay = new Map((x.targets?.history ?? []).map((h) => [h.date, h.outKcal]));
  if (t) outByDay.set(today, t.parts.burnKcal + t.parts.todayAdjustKcal);
  const r1 = (v: number) => Math.round(v * 10) / 10;
  const days = Array.from({ length: 14 }, (_, i) => addDays(today, i - 13)).map((d) => {
    const meals = x.meals.filter((m) => m.date === d);
    const tot = totals(meals.flatMap((m) => m.items));
    const w = x.wearable.find((n) => n.date === d);
    const day: Record<string, unknown> = { date: d };
    if (meals.length) {
      day.food = {
        kcal: tot.kcal, proteinG: tot.proteinG, carbsG: tot.carbsG, fatG: tot.fatG, fiberG: tot.fiberG,
        ...(tot.known.includes("alcoholG") && tot.micros.alcoholG ? { alcoholG: tot.micros.alcoholG } : {}),
        ...(tot.known.includes("caffeineMg") && tot.micros.caffeineMg ? { caffeineMg: tot.micros.caffeineMg } : {}),
        meals: meals.map((m) => `${m.slot}: ${m.items.map((i) => `${i.name}${i.amount ? ` (${i.amount})` : ""} ${Math.round(i.kcal)} kcal`).join(", ")}`),
        completeLog: tot.kcal >= TARGET_RULES.completeDayKcal,
      };
    }
    if (outByDay.has(d)) day.energyOutKcal = outByDay.get(d);
    if (w) {
      day.oura = Object.fromEntries(Object.entries({
        sleepScore: w.sleepScore, hrvMs: w.hrv, restingHr: w.rhr,
        tempVsBaselineF: w.tempDev != null ? r1(w.tempDev * 1.8) : null,
        steps: w.steps, activeKcal: w.activeKcal, moveGoalKcal: w.activeTargetKcal,
        stressHighMin: w.stressHighMin, recoveryHighMin: w.recoveryHighMin, stressDay: w.stressSummary, resilience: w.resilience,
        cardiovascularAge: w.vascularAge, vo2Max: w.vo2Max,
      }).filter(([, v]) => v != null));
    }
    const labels = x.tags.filter((g) => g.date === d).map((g) => (g.amount != null ? `${g.name} ${tagAmount(g)}` : g.name));
    if (labels.length) day.labels = labels;
    const wo = x.workouts.filter((g) => g.date === d).map((g) => ({ type: g.type, minutes: g.minutes, kcal: g.kcal }));
    if (wo.length) day.workouts = wo;
    const wt = x.weights.filter((g) => g.date === d);
    if (wt.length && !x.pregnant) day.weightLb = wt[wt.length - 1].lb;
    return day;
  });
  const eaten = totals(dayItems(x.meals, today));
  const scan = x.scans.at(-1);
  const ws = weightSummary(x.weights, today);
  return {
    units: "US: lb, °F, kcal. Grams for nutrients.",
    today: t ? {
      mode: t.mode,
      eatenSoFar: { kcal: eaten.kcal, proteinG: eaten.proteinG, fiberG: eaten.fiberG, carbsG: eaten.carbsG, fatG: eaten.fatG },
      targets: { kcal: t.kcal, rangeLow: t.rangeLow, rangeHigh: t.rangeHigh, proteinG: t.proteinG, proteinFloorG: t.proteinFloorG, fiberG: fiberTargetG(x.pregnant), carbsG: t.carbsG, fatG: t.fatG },
      howTodaysNeedIsBuilt: {
        restingKcal: t.parts.restingKcal, leanMassLb: kgToLb(t.parts.leanKg), leanEstimated: t.parts.leanEstimated,
        usualMovementKcal: t.parts.activityKcal, digestionKcal: t.parts.formulaBurnKcal - t.parts.restingKcal - t.parts.activityKcal,
        tunedFromHerLogAndWeightKcal: t.parts.burnKcal - t.parts.formulaBurnKcal,
        todaysMovementVsUsualKcal: t.parts.todayAdjustKcal, planAdjustKcal: t.parts.modeAdjustKcal, floorKcal: t.parts.floorKcal,
        note: "Wearable movement is counted at 75% because devices overestimate burn.",
      },
      targetReason: x.targets?.today?.reason ?? null,
    } : null,
    last14Days: days,
    energyBalance: energyBalance({ intake: intakeByDay(x.meals), burnKcal: x.targets?.today?.burnEstimate ?? null, weights: x.weights, today }),
    weightTrend: x.pregnant ? null : { sevenDayAvgLb: ws.avg, lbPerWeekDown: ws.rate },
    latestDexa: scan && !x.pregnant ? { date: scan.date, bodyFatPct: scan.bodyFatPct, leanLb: scan.leanLb, fatLb: scan.fatLb, visceralLb: scan.visceralLb } : null,
    goals: x.goalInfo ? {
      headline: x.goalInfo.headline, line: x.goalInfo.line,
      ranked: x.goalInfo.goals.filter((g) => g.mode !== "inactive").map((g) => ({ goal: g.label, mode: g.mode, why: g.reason })),
    } : null,
    patternsFound: x.patterns.slice(0, 8).map((p) => patternLine(p)),
  };
}
