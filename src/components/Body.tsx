import { useState } from "react";
import { rateLabel } from "../../shared/body";
import { localToday, prettyDate } from "../../shared/dates";
import { Fold } from "./Fold";
import {
  ACTIVITY_GOAL_LABEL, countsTowardGoal, weekProgress, WORKOUT_LABEL, type ActivityGoal, type Workout, type WorkoutType,
} from "../../shared/workouts";
import { api } from "../lib/api";
import { useStore } from "../lib/store";

export const TYPE_COLOR: Record<WorkoutType, string> = {
  strength: "var(--brand)", yoga: "var(--luteal)", cardio: "var(--fertile)", hike: "var(--follicular)", walk: "var(--low)", other: "var(--muted)",
};
const QUICK_TYPES: WorkoutType[] = ["strength", "yoga", "cardio", "hike", "walk"];

/** A small ring: how many of this week's movement goals are hit. */
export function WeekRing({ hit, total, size = 44 }: { hit: number; total: number; size?: number }) {
  const r = size / 2 - 4;
  const c = 2 * Math.PI * r;
  const frac = total ? hit / total : 0;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${hit} of ${total} movement goals this week`} className="week-ring">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-2)" strokeWidth="5" />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={hit >= total && total ? "var(--follicular)" : "var(--brand)"} strokeWidth="5"
        strokeDasharray={`${c * frac} ${c}`} strokeLinecap="round" transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" style={{ fontSize: size * 0.3, fontWeight: 700, fill: "var(--ink)" }}>{hit}/{total}</text>
    </svg>
  );
}

const goalText = (g: { kind: ActivityGoal["kind"]; done: number; target: number }) => `${ACTIVITY_GOAL_LABEL[g.kind]} ${Math.min(g.done, 9)}/${g.target}`;

/** Today: weight trend and this week's movement, with two-tap logging for both. */
export function BodyCard() {
  const { weight, workouts, activityGoals, goals } = useStore();
  const [sheet, setSheet] = useState<"" | "weight" | "workout">("");
  if (!goals) return null; // main account only
  const today = localToday();
  const week = weekProgress(workouts, activityGoals, today);
  const todays = workouts.filter((w) => w.date === today);
  const rate = rateLabel(weight.rate);
  return (
    <div className="card stack body-card">
      <div className="body-row">
        <div className="stack" style={{ gap: 2, flex: 1 }}>
          <span className="tiny muted">Weight · 7-day average</span>
          <b className="body-big">{weight.avg !== null ? `${weight.avg} lb` : weight.last ? "—" : "Not logged yet"}</b>
          <span className="tiny muted">
            {weight.last ? `Last ${weight.last.lb} lb${weight.last.date === today ? " today" : `, ${prettyDate(weight.last.date)}`}` : "Log a few mornings to see your trend."}
            {rate ? ` · ${rate}` : weight.last && weight.avg === null ? " · the average needs 3 mornings" : ""}
          </span>
        </div>
        <button className="btn" onClick={() => setSheet("weight")}>Log weight</button>
      </div>
      <div className="body-row">
        <WeekRing hit={week.hit} total={week.total} />
        <div className="stack" style={{ gap: 4, flex: 1 }}>
          <span className="tiny muted">Movement this week</span>
          <div className="chips">
            {week.goals.map((g) => <span key={g.kind} className={`chip static${g.hit ? " hit" : ""}`}>{g.hit ? "✓ " : ""}{goalText(g)}</span>)}
          </div>
          {todays.length > 0 && <span className="tiny muted">Today: {todays.map((w) => `${WORKOUT_LABEL[w.type]}${w.minutes ? ` ${w.minutes} min` : ""}`).join(", ")}</span>}
        </div>
        <button className="btn" onClick={() => setSheet("workout")}>Log workout</button>
      </div>
      <a className="tiny" href="#/calendar/movement">Movement calendar →</a>
      {sheet === "weight" && <WeightSheet onClose={() => setSheet("")} />}
      {sheet === "workout" && <WorkoutSheet onClose={() => setSheet("")} />}
    </div>
  );
}

/** Number pad, prefilled with the last weight: open and Save is two taps on a same-weight morning. */
export function WeightSheet({ onClose }: { onClose: () => void }) {
  const { weight, reload } = useStore();
  const today = localToday();
  const [date, setDate] = useState(today);
  const [lb, setLb] = useState(weight.last ? String(weight.last.lb) : "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const save = async () => {
    setBusy(true);
    setErr("");
    try {
      // Today's entry carries the time (so the first morning reading wins); a past date counts as morning.
      await api.addWeight(date, Number(lb), date === today ? new Date().toISOString() : null);
      await reload();
      onClose();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="backdrop" onClick={onClose}>
      <div className="sheet stack" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Log weight">
        <div className="row between"><h2>Log weight</h2><button className="btn ghost" onClick={onClose} aria-label="Close">✕</button></div>
        <label className="weight-input">
          <input type="number" inputMode="decimal" step="0.1" min={60} max={500} autoFocus value={lb} onChange={(e) => setLb(e.target.value)} onFocus={(e) => e.target.select()}
            onKeyDown={(e) => e.key === "Enter" && lb && save()} aria-label="Weight in pounds" />
          <span>lb</span>
        </label>
        <label className="row small" style={{ gap: 8 }}>
          <span className="muted">Date</span>
          <input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value || today)} style={{ width: "auto" }} />
        </label>
        <p className="tiny muted">Bloom uses the first reading of each morning and only talks about the 7-day average, so one day's number never matters much.</p>
        {err && <div className="notice err small">{err}</div>}
        <button className="btn primary" disabled={!lb || busy} onClick={save}>{busy ? "Saving…" : "Save"}</button>
      </div>
    </div>
  );
}

/** Pick minutes (45 is preselected), then one tap on a type saves it. */
export function WorkoutSheet({ onClose, date: initialDate }: { onClose: () => void; date?: string }) {
  const { reload } = useStore();
  const today = localToday();
  const [date, setDate] = useState(initialDate ?? today);
  const [minutes, setMinutes] = useState(45);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const save = async (type: WorkoutType) => {
    setBusy(true);
    setErr("");
    try {
      await api.addWorkout({ date, type, minutes, kcal: null, source: "manual" });
      await reload();
      onClose();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="backdrop" onClick={onClose}>
      <div className="sheet stack" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Log a workout">
        <div className="row between"><h2>Log a workout</h2><button className="btn ghost" onClick={onClose} aria-label="Close">✕</button></div>
        <div className="field-label">How long</div>
        <div className="chips">
          {[15, 30, 45, 60, 90].map((m) => <button key={m} className="chip" aria-pressed={minutes === m} onClick={() => setMinutes(m)}>{m} min</button>)}
          <input type="number" inputMode="numeric" min={1} max={600} value={minutes} onChange={(e) => setMinutes(Number(e.target.value) || 0)} style={{ width: 80 }} aria-label="Minutes" />
        </div>
        <label className="row small" style={{ gap: 8 }}>
          <span className="muted">Date</span>
          <input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value || today)} style={{ width: "auto" }} />
        </label>
        <div className="field-label">Tap the type to save</div>
        <div className="workout-types">
          {QUICK_TYPES.map((t) => (
            <button key={t} className="workout-type" disabled={busy} onClick={() => save(t)}>
              <i style={{ background: TYPE_COLOR[t] }} />{WORKOUT_LABEL[t]}
              <small>{countsTowardGoal(t) ? "counts toward your goals" : "adds to calories burned"}</small>
            </button>
          ))}
        </div>
        <p className="tiny muted">If Oura or Apple Health has the same session, Bloom merges them instead of counting it twice.</p>
        {err && <div className="notice err small">{err}</div>}
      </div>
    </div>
  );
}

/** Settings → Movement goals. */
export function ActivityGoalsSettings() {
  const { activityGoals, reload, goals } = useStore();
  const [form, setForm] = useState<ActivityGoal[] | null>(null);
  const [saved, setSaved] = useState(false);
  if (!goals) return null;
  const list = form ?? activityGoals;
  const set = (kind: ActivityGoal["kind"], patch: Partial<ActivityGoal>) => setForm(list.map((g) => (g.kind === kind ? { ...g, ...patch } : g)));
  return (
    <Fold title="Movement goals">
      <p className="muted small">Per week, Sunday to Saturday. A session counts when it's logged (here, in Oura or in Apple Health) as that type, with no minimum length. Walks add to calories burned but never tick off a goal.</p>
      {list.map((g) => (
        <div key={g.kind} className="row between" style={{ gap: 10 }}>
          <label className="row" style={{ gap: 8, flex: 1 }}>
            <input type="checkbox" checked={g.active} onChange={(e) => set(g.kind, { active: e.target.checked })} style={{ width: 20, height: 20 }} />
            <span>{ACTIVITY_GOAL_LABEL[g.kind]}</span>
          </label>
          <input type="number" min={0} max={14} value={g.perWeek} onChange={(e) => set(g.kind, { perWeek: Number(e.target.value) })} style={{ width: 64 }} aria-label={`${ACTIVITY_GOAL_LABEL[g.kind]} per week`} />
          <span className="small muted" style={{ minWidth: 92 }}>{g.upTo ? `to ${g.upTo}×` : "×"} a week</span>
        </div>
      ))}
      <button className="btn primary" disabled={!form} onClick={async () => {
        await api.saveActivityGoals(list);
        await reload();
        setForm(null);
        setSaved(true);
        setTimeout(() => setSaved(false), 1500);
      }}>{saved ? "Saved ✓" : "Save"}</button>
    </Fold>
  );
}
