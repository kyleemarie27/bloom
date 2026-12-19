import { useEffect, useState } from "react";
import { addDays } from "../../shared/dates";
import { gaLabel, gaLong, standardSchedule, type Gestation } from "../../shared/pregnancy";
import { personalGestation, scansForAi, timelineForAi } from "../../shared/scans";
import type { DayLog, Pregnancy } from "../../shared/types";
import { weekContent, type WeekContent } from "../content/pregnancy";
import { api, type DayPlan } from "./api";
import { useStore } from "./store";
import { ouraVsStudy } from "../../shared/ouraStudy";
import type { WearableDay } from "../../shared/wearable";

type Result = { line: string; plan: DayPlan | null };

/** A short, stable fingerprint of a string. */
function hash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** The value, once it has stopped changing for a moment (a burst of taps rewrites the plan once). */
function useSettled(value: string, ms = 2500): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    if (value === settled) return;
    if (!settled) { setSettled(value); return; }
    const t = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(t);
  }, [value, settled, ms]);
  return settled;
}

/** One request per day, shared by everything on screen that uses it (note, to-dos, partner move, Ask ideas). */
const pending = new Map<string, Promise<Result>>();

function context(date: string, g: Gestation, preg: Pregnancy, week: WeekContent, byDate: Map<string, DayLog>, wearable: WearableDay[]) {
  const days = Array.from({ length: 7 }, (_, n) => addDays(date, -n));
  return {
    pregnant: true,
    today: date,
    gestationalAge: gaLong(g),
    trimester: g.trimester,
    dueDate: preg.dueDate,
    dueDateFrom: preg.dueDateSource,
    scans: scansForAi(preg),
    timelines: timelineForAi(date, preg),
    names: { pregnant: preg.momName ?? null, partner: preg.partnerName ?? null },
    thisWeek: week.headline,
    todaysLine: week.days[Math.max(0, Math.min(6, g.days))],
    babyThisWeek: week.baby.map((b) => b.t),
    weekToDoList: week.todo.map((t) => t.t),
    upcomingAppointments: preg.appointments.filter((a) => a.date >= date).slice(0, 3).map((a) => `${a.date}: ${a.title}`),
    typicallyDueSoon: standardSchedule(preg).filter((s) => s.to >= date).slice(0, 3).map((s) => `${s.title} (weeks ${s.fromWeek}-${s.toWeek})`),
    recentLogs: days.map((d) => {
      const l = byDate.get(d);
      return l ? { date: d, symptoms: l.symptoms, mood: l.mood, ...l.preg } : null;
    }).filter(Boolean),
    // Her Oura nights against the Oura pregnancy study (shared/ouraStudy.ts).
    ouraVsStudy: ouraVsStudy(wearable, preg.dueDate, date, !!preg.ended),
  };
}

/**
 * Today's personal line and plan for a pregnancy (`p` is null outside pregnancy mode).
 * `plan` stays null when AI is off or the plan couldn't be written.
 * It's always written for the body timeline when a scan gives one (whichever timeline Today shows),
 * so flipping the toggle doesn't rewrite it; the context tells the AI both ages.
 */
export function useTodayPlan(date: string, p: { g: Gestation; preg: Pregnancy; week: WeekContent } | null) {
  const { byDate, wearable, aiEnabled: ai } = useStore();
  const aiEnabled = ai && !!p;
  const [res, setRes] = useState<Result | null>(null);
  const [err, setErr] = useState("");
  const g = p ? personalGestation(date, p.preg) : null;
  // Today's check-in is part of the key, so the plan (and the one tip on Today) is rewritten for how
  // she says she is: once after the first check-in, and again if she changes it.
  const today = byDate.get(date);
  const checkIn = today ? `${today.symptoms ?? ""}|${today.mood ?? ""}` : "";
  const liveKey = g ? `preg-${gaLabel(g).replace(" ", "")}${checkIn.replace(/\|/g, "") ? `-c${hash(checkIn)}` : ""}` : "";
  const key = useSettled(liveKey);

  useEffect(() => {
    if (!p || !g || !aiEnabled) return;
    const { preg } = p;
    const week = weekContent(g.weeks);
    let live = true;
    const id = `${date}|${key}`;
    if (!pending.has(id)) {
      const p = api.dailyNote(date, key, context(date, g, preg, week, byDate, wearable)).then((r) => ({ line: r.line, plan: r.plan ?? null }));
      p.catch(() => pending.delete(id));
      pending.set(id, p);
    }
    pending.get(id)!.then((r) => live && setRes(r)).catch((e) => live && setErr((e as Error).message));
    return () => {
      live = false;
    };
    // Logs are read when the key changes: once a day, and again when today's check-in changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, key, aiEnabled]);

  return { line: res?.line ?? null, plan: res?.plan ?? null, loading: aiEnabled && !res && !err, err };
}
