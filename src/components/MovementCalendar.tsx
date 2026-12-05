import { useMemo, useState } from "react";
import { phaseFor, type Phase } from "../../shared/cycle";
import { addDays, localToday, parseISO, prettyDate } from "../../shared/dates";
import { activePregnancy } from "../../shared/pregnancy";
import { countsTowardGoal, weekProgress, WORKOUT_LABEL, WORKOUT_TYPES, type Workout } from "../../shared/workouts";
import { api } from "../lib/api";
import { useStore } from "../lib/store";
import { TYPE_COLOR, WeekRing, WorkoutSheet } from "./Body";

const PHASE_BAND: Partial<Record<Phase, string>> = {
  menstrual: "var(--period)", follicular: "var(--follicular)", fertile: "var(--fertile)", ovulation: "var(--ovulation)",
  tww_early: "var(--luteal)", tww_mid: "var(--luteal)", tww_late: "var(--luteal)", late: "var(--luteal)",
};

/**
 * Calendar → Movement: a dot per workout type on each day, a ring per week for the movement goals hit,
 * and the cycle phase as a thin band under each day. Tap a day to see (and remove) its sessions.
 */
export function MovementCalendar({ cursor }: { cursor: string }) {
  const { workouts, activityGoals, model, settings, reload } = useStore();
  const today = localToday();
  const [sel, setSel] = useState<string | null>(today);
  const [logging, setLogging] = useState(false);
  const first = parseISO(cursor);
  const gridStart = addDays(cursor, -first.getUTCDay());
  const weeks = Array.from({ length: 6 }, (_, w) => Array.from({ length: 7 }, (_, d) => addDays(gridStart, w * 7 + d)));
  const byDate = useMemo(() => {
    const m = new Map<string, Workout[]>();
    for (const w of workouts) m.set(w.date, [...(m.get(w.date) ?? []), w]);
    return m;
  }, [workouts]);
  const pregnant = !!activePregnancy(settings);
  const selected = sel ? byDate.get(sel) ?? [] : [];

  return (
    <div className="stack">
      <div className="card">
        <div className="mcal">
          {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => <div key={i} className="dow">{d}</div>)}
          <div className="dow">Goals</div>
          {weeks.map((days) => {
            const p = weekProgress(workouts, activityGoals, days[0]);
            return [
              ...days.map((d) => {
                const ws = byDate.get(d) ?? [];
                const types = WORKOUT_TYPES.filter((t) => ws.some((w) => w.type === t));
                const band = !pregnant && d <= addDays(today, 30) ? PHASE_BAND[phaseFor(d, model).phase] : undefined;
                return (
                  <button key={d} onClick={() => setSel(d)} aria-label={`${prettyDate(d, true)}: ${ws.length ? ws.map((w) => WORKOUT_LABEL[w.type]).join(", ") : "no workouts"}`}
                    className={[d.slice(0, 7) !== cursor.slice(0, 7) && "out", d === today && "today", d === sel && "sel"].filter(Boolean).join(" ")}>
                    <span>{parseISO(d).getUTCDate()}</span>
                    <span className="mdots">{types.map((t) => <i key={t} style={{ background: TYPE_COLOR[t] }} className={countsTowardGoal(t) ? "" : "small"} />)}</span>
                    {band && <span className="mband" style={{ background: band }} />}
                  </button>
                );
              }),
              <div key={`r${days[0]}`} className="mring">{days[0] <= today ? <WeekRing hit={p.hit} total={p.total} size={34} /> : null}</div>,
            ];
          })}
        </div>
      </div>
      <div className="legend">
        {(["strength", "yoga", "cardio", "hike", "walk"] as const).map((t) => <span key={t}><i style={{ background: TYPE_COLOR[t], borderRadius: 99, width: 8, height: 8 }} />{WORKOUT_LABEL[t]}</span>)}
        <span><span className="tiny">2/3</span>Weekly goals hit</span>
        {!pregnant && <span><i style={{ background: "var(--follicular)", height: 3 }} />Cycle phase</span>}
      </div>
      {sel && (
        <div className="card stack">
          <div className="row between">
            <h2>{prettyDate(sel, true)}</h2>
            {sel <= today && <button className="btn" onClick={() => setLogging(true)}>＋ Log</button>}
          </div>
          {selected.length === 0 ? <p className="muted small">No workouts logged.</p> : selected.map((w) => (
            <div key={w.id} className="row between small">
              <span>
                <i className="type-dot" style={{ background: TYPE_COLOR[w.type] }} /> <b>{WORKOUT_LABEL[w.type]}</b>
                {w.minutes ? ` · ${w.minutes} min` : ""}{w.kcal ? ` · ${w.kcal} kcal` : ""}
                <span className="muted"> · {w.source.split("+").map((s) => (s === "manual" ? "logged" : s === "oura" ? "Oura" : s === "health" ? "Apple Health" : s)).join(" + ")}</span>
                {!countsTowardGoal(w.type) && <span className="muted"> · adds to calories, not goals</span>}
              </span>
              <button className="btn ghost danger" onClick={async () => {
                if (!confirm("Remove this workout?")) return;
                await api.deleteWorkout(w.id!);
                await reload();
              }}>Remove</button>
            </div>
          ))}
          {logging && <WorkoutSheet date={sel} onClose={() => setLogging(false)} />}
        </div>
      )}
    </div>
  );
}
