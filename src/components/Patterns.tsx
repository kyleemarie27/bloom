import { useMemo, useState } from "react";
import { phaseFor } from "../../shared/cycle";
import { addDays, localToday } from "../../shared/dates";
import { findPatterns, MIN_WITH, OUTCOMES, patternLine, type OutcomeKey, type Pattern } from "../../shared/insights";
import { activePregnancy } from "../../shared/pregnancy";
import { useStore } from "../lib/store";

const FILTERS: { key: OutcomeKey | "all"; label: string }[] = [
  { key: "all", label: "All" }, { key: "sleep", label: "Sleep" }, { key: "hrv", label: "HRV" }, { key: "rhr", label: "Resting HR" }, { key: "weight", label: "Weight" },
];

/**
 * Patterns in her own data: tags, foods, workouts and pairs against the next night and next morning,
 * adjusted for the cycle (shared/insights.ts). Main account only.
 */
export function PatternsCard() {
  const { role, tags, meals, workouts, wearable, weights, model, settings } = useStore();
  const [filter, setFilter] = useState<OutcomeKey | "all">("all");
  const [showAll, setShowAll] = useState(false);
  const today = localToday();
  const pregnant = !!activePregnancy(settings);
  const result = useMemo(() => {
    const phaseOf = (d: string) => {
      const p = phaseFor(d, model).phase;
      return p === "unknown" ? null : p === "ovulation" ? "fertile" : p.startsWith("tww") || p === "late" ? "luteal" : p;
    };
    return findPatterns({
      from: addDays(today, -180), to: addDays(today, -1), tags, meals, workouts,
      nights: wearable, weights: pregnant ? [] : weights, phaseOf,
    });
  }, [tags, meals, workouts, wearable, weights, model, today, pregnant]);
  if (role === "partner") return null;

  const list = result.patterns.filter((p) => filter === "all" || p.outcome === filter);
  const shown = showAll ? list : list.slice(0, 6);
  const building = result.tracking.filter((t) => t.needed > 0 && t.kind !== "food").slice(0, 8);
  const ready = result.tracking.filter((t) => t.needed === 0).length;

  return (
    <div className="card stack">
      <h2>What moves your sleep and weight</h2>
      <p className="tiny muted">
        Days with each tag, food or workout, compared with days without, on the next night's Oura numbers and the next morning's weigh-in.
        Adjusted for where you are in your cycle. Patterns in your data, not proof of a cause.
      </p>
      {result.patterns.length > 0 && (
        <div className="chips">
          {FILTERS.map((f) => <button key={f.key} className="chip" aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}>{f.label}</button>)}
        </div>
      )}
      {shown.map((p) => <PatternRow key={p.key + p.outcome} p={p} />)}
      {list.length > shown.length && <button className="btn ghost" onClick={() => setShowAll(true)}>Show {list.length - shown.length} more</button>}
      {result.patterns.length === 0 && (
        <p className="small muted">
          {ready > 0
            ? `Nothing stands out yet across the ${ready} things with enough days. That's useful too: they aren't moving your numbers much.`
            : `Log tags and food for a few weeks. Each one needs at least ${MIN_WITH} days, plus days without it, before Bloom can compare.`}
        </p>
      )}
      {building.length > 0 && (
        <div className="stack" style={{ gap: 4 }}>
          <span className="field-label">Still learning</span>
          <div className="chips">
            {building.map((t) => <span key={t.key} className="chip static">{t.label} · {t.needed} more {t.needed === 1 ? "day" : "days"}</span>)}
          </div>
        </div>
      )}
    </div>
  );
}

function PatternRow({ p }: { p: Pattern }) {
  const o = OUTCOMES[p.outcome];
  const tone = p.good === true ? "good" : p.good === false ? "watch" : "";
  return (
    <div className={`pattern ${tone} stack`} style={{ gap: 2 }}>
      <span className="small">{patternLine(p)}</span>
      <span className="tiny muted">{p.kind === "pair" ? "Together · " : ""}{o.label}{Math.abs(p.strength) >= 3 ? " · a clear pattern" : " · worth watching"}</span>
      {p.alongside && <span className="tiny muted">Often on the same days as {p.alongside.toLowerCase()}, which shows this more strongly, so it may be {p.alongside.toLowerCase()} doing it.</span>}
    </div>
  );
}
