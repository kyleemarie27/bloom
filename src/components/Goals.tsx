import { useEffect, useState } from "react";
import { localToday } from "../../shared/dates";
import { GOAL_LABEL, LIMITS, sortGoals, type Goal, type GoalMode, type GoalState } from "../../shared/goals";
import { useStore } from "../lib/store";
import { Fold } from "./Fold";

const MODE_LABEL: Record<GoalMode, string> = {
  trying: "Trying",
  pregnant: "Pregnant",
  deficit: "Small deficit",
  maintenance: "Maintenance",
  off: "Off",
  done: "Reached",
  waiting: "Waiting",
  hold: "Holding",
  informs: "Informs advice",
  inactive: "Turned off",
};

const fmt = (n: number | null, step = 1) => (n === null ? "–" : (Math.round(n / step) * step).toLocaleString());

/** The one-line goal mode on Today. Main account only; nothing shows until goals load. */
export function GoalLine() {
  const { goalInfo: g } = useStore();
  if (!g) return null;
  return (
    <a className={`card goal-line mode-${g.weightMode}`} href="#/settings/goals">
      <span className="goal-pill">{g.headline}</span>
      <span className="goal-text">{g.line}</span>
      <span className="goal-more" aria-hidden>›</span>
    </a>
  );
}

function LimitsSummary({ s }: { s: GoalState }) {
  const l = s.limits;
  return (
    <div className="notice small stack" style={{ gap: 4 }}>
      <b>Today's limits</b>
      <span>
        {l.maxDeficitKcal ? `Deficit up to ${l.maxDeficitKcal} kcal.` : "No deficit today."}{" "}
        Protein at least {fmt(l.proteinFloorG)} g (aim {fmt(l.proteinTargetG)} g). Fat at least {l.fatMinPct}% of calories.
      </span>
      {l.calorieFloorKcal !== null && (
        <span>
          Calories never below about {fmt(l.calorieFloorKcal, 50)} plus the day's workouts; maintenance days aim near {fmt(l.maintenanceAimKcal, 50)}.
          {l.leanEstimated && <span className="muted"> Lean mass is estimated at 20% body fat until a DEXA is loaded.</span>}
        </span>
      )}
      <span className="tiny muted">These floors live in Bloom's code. Coach and AI suggestions are held to them.</span>
    </div>
  );
}

/** Height, for BMI and the pregnancy weight-gain range. Saves as soon as both boxes are filled. */
function HeightField() {
  const { settings, setSettings } = useStore();
  const h = settings.heightIn ?? null;
  const [ft, setFt] = useState(h ? String(Math.floor(h / 12)) : "");
  const [inch, setInch] = useState(h ? String(Math.round((h % 12) * 2) / 2) : "");
  const [saved, setSaved] = useState(false);
  const commit = async () => {
    const total = ft === "" ? null : Number(ft) * 12 + Number(inch || 0);
    const heightIn = total && total >= 48 && total <= 84 ? total : null;
    if (heightIn === h) return;
    await setSettings({ ...settings, heightIn });
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  };
  return (
    <div className="stack" style={{ gap: 4 }}>
      <div className="field-label">Height {saved && <span className="muted">· saved ✓</span>}</div>
      <div className="grid2">
        <label><span className="tiny muted">feet</span><input type="number" inputMode="numeric" min={4} max={7} value={ft} onChange={(e) => setFt(e.target.value)} onBlur={commit} /></label>
        <label><span className="tiny muted">inches</span><input type="number" inputMode="decimal" step="0.5" min={0} max={11.5} value={inch} onChange={(e) => setInch(e.target.value)} onBlur={commit} /></label>
      </div>
      <span className="tiny muted">Used for the healthy weight-gain range if you're pregnant. Never shown to your partner.</span>
    </div>
  );
}

/** Settings → Goals: the four goals in rank order, their targets, and today's mode for each. */
export function GoalsSettings() {
  const { goals, setGoals, goalInfo, prediction, refreshPrediction } = useStore();
  const [form, setForm] = useState<Goal[] | null>(goals);
  // Today's modes read the prediction too; fetch it if Settings was opened first (the server caches it).
  useEffect(() => {
    if (!prediction) refreshPrediction().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [saved, setSaved] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => setForm(goals), [goals]);
  if (!form || !goals) return null;

  const list = sortGoals(form);
  const status = (k: Goal["kind"]) => goalInfo?.goals.find((x) => x.kind === k);
  const dirty = JSON.stringify(sortGoals(goals)) !== JSON.stringify(list);
  const update = (kind: Goal["kind"], patch: Partial<Goal>) => setForm(list.map((g) => (g.kind === kind ? { ...g, ...patch } : g)));
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 1 || j >= list.length) return; // conceive stays first
    const next = [...list];
    [next[i], next[j]] = [next[j], next[i]];
    setForm(next.map((g, k) => ({ ...g, rank: k + 1 })));
  };
  const save = async (next = list) => {
    setErr("");
    try {
      await setGoals(next);
      setSaved(true);
      setTimeout(() => setSaved(false), 1500);
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const num = (v: string) => (v === "" ? null : Number(v));
  const stop = goalInfo?.hardStop && goalInfo.weightMode !== "pregnancy" ? goalInfo.hardStop : null;

  return (
    <Fold title="Goals" id="goals" className="goals-card">
      <p className="muted small">
        Ranked: a higher goal can pause a lower one, never the reverse. Conceiving always comes first, so the cycle decides which days can be
        deficit days. Bloom works out each goal's mode every day; everything else reads from it.
      </p>
      {goalInfo && <p className="small"><b>Today: {goalInfo.headline}.</b> {goalInfo.line}</p>}

      {stop && (
        <div className="notice warn stack" style={{ gap: 8 }}>
          <span>
            Weight loss turned itself off on {stop.date} ({stop.kind === "loss" ? "the loss" : "a positive test"}). It stays off until you turn it back on.
            {goalInfo?.firstCycleAfterLoss && " Even then, this first cycle stays at maintenance."}
          </span>
          <button
            className="btn"
            style={{ alignSelf: "flex-start" }}
            onClick={() => save(list.map((g) => (g.kind === "lose" ? { ...g, active: true, started: localToday() } : g)))}
          >
            Turn weight loss back on
          </button>
        </div>
      )}

      <ol className="goal-list">
        {list.map((g, i) => {
          const st = status(g.kind);
          return (
            <li key={g.kind} className={`goal-row${g.active ? "" : " off"}`}>
              <div className="row between" style={{ alignItems: "flex-start", gap: 8 }}>
                <div className="stack" style={{ gap: 4, flex: 1 }}>
                  <div className="row wrap" style={{ gap: 8 }}>
                    <span className="goal-rank">{i + 1}</span>
                    <b>{g.kind === "lose" && g.target ? `Lose about 5 lb, gently, to ${g.target} lb` : g.kind === "maintain" && g.target ? `Hold ${g.target} lb as a set point` : GOAL_LABEL[g.kind]}</b>
                    {st && <span className={`goal-chip m-${st.mode}`}>{MODE_LABEL[st.mode]}</span>}
                  </div>
                  {st && <span className="small muted">{st.reason}</span>}
                </div>
                {g.kind !== "conceive" && (
                  <div className="goal-move">
                    <button className="btn ghost" aria-label="Move up" disabled={i <= 1} onClick={() => move(i, -1)}>↑</button>
                    <button className="btn ghost" aria-label="Move down" disabled={i === list.length - 1} onClick={() => move(i, 1)}>↓</button>
                  </div>
                )}
              </div>

              {g.kind === "lose" && (
                <div className="grid2">
                  <label><div className="field-label">Target (lb)</div>
                    <input type="number" step="0.5" min={70} max={400} value={g.target ?? ""} onChange={(e) => update("lose", { target: num(e.target.value) })} /></label>
                </div>
              )}
              {g.kind === "maintain" && (
                <div className="grid3">
                  <label><div className="field-label">Set point (lb)</div>
                    <input type="number" step="0.5" min={70} max={400} value={g.target ?? ""} onChange={(e) => update("maintain", { target: num(e.target.value) })} /></label>
                  <label><div className="field-label">Band from</div>
                    <input type="number" step="0.5" min={70} max={400} value={g.bandLow ?? ""} onChange={(e) => update("maintain", { bandLow: num(e.target.value) })} /></label>
                  <label><div className="field-label">to</div>
                    <input type="number" step="0.5" min={70} max={400} value={g.bandHigh ?? ""} onChange={(e) => update("maintain", { bandHigh: num(e.target.value) })} /></label>
                </div>
              )}
              {g.kind === "body_comp" && (
                <div className="grid2">
                  <label><div className="field-label">Body fat target (%)</div>
                    <input type="number" step="0.5" min={LIMITS.minBodyFatTargetPct} max={50} value={g.target ?? ""} onChange={(e) => update("body_comp", { target: num(e.target.value) })} />
                    <div className="tiny muted">Not below {LIMITS.minBodyFatTargetPct}%: lower body fat can stop ovulation.</div></label>
                </div>
              )}
              <label className="row" style={{ gap: 10 }}>
                <input
                  type="checkbox"
                  checked={g.active}
                  style={{ width: 20, height: 20 }}
                  // Turning weight loss on (again) moves its start past any earlier stop.
                  onChange={(e) => update(g.kind, { active: e.target.checked, ...(g.kind === "lose" && e.target.checked ? { started: localToday(), ended: null } : {}) })}
                />
                <span className="small">On</span>
              </label>
            </li>
          );
        })}
      </ol>

      <HeightField />
      {goalInfo && <LimitsSummary s={goalInfo} />}
      {err && <div className="notice err small">{err}</div>}
      <button className="btn primary" disabled={!dirty && !saved} onClick={() => save()}>{saved ? "Saved ✓" : "Save goals"}</button>
    </Fold>
  );
}
