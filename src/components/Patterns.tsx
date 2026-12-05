import { useMemo, useState } from "react";
import { phaseFor } from "../../shared/cycle";
import { addDays, localToday } from "../../shared/dates";
import { findPatterns, MIN_WITH, OUTCOMES, patternLine, plateLine, type OutcomeKey, type Pattern } from "../../shared/insights";
import { activePregnancy } from "../../shared/pregnancy";
import { useStore } from "../lib/store";

const FILTERS: { key: OutcomeKey | "all"; label: string }[] = [
  { key: "all", label: "All" }, { key: "sleep", label: "Sleep" }, { key: "hrv", label: "HRV" }, { key: "rhr", label: "Resting HR" }, { key: "weight", label: "Weight" },
];
const ROMAN = ["i", "ii", "iii", "iv", "v"];

/** Her patterns (shared/insights.ts): tags, foods, workouts and pairs against the next night and morning. */
export function usePatterns() {
  const { tags, meals, workouts, wearable, weights, model, settings } = useStore();
  const today = localToday();
  const pregnant = !!activePregnancy(settings);
  return useMemo(() => {
    const phaseOf = (d: string) => {
      const p = phaseFor(d, model).phase;
      return p === "unknown" ? null : p === "ovulation" ? "fertile" : p.startsWith("tww") || p === "late" ? "luteal" : p;
    };
    return findPatterns({
      from: addDays(today, -180), to: addDays(today, -1), tags, meals, workouts,
      nights: wearable, weights: pregnant ? [] : weights, phaseOf,
    });
  }, [tags, meals, workouts, wearable, weights, model, today, pregnant]);
}

/** Every day with and every day without, as dots against her usual: the plate's chart. */
function DotStrip({ p }: { p: Pattern }) {
  const v = p.values;
  if (!v) return null;
  const W = 340, H = 118;
  const all = [...v.with, ...v.without];
  const span = Math.max(4, ...all.map((x) => Math.abs(x))) * 1.1;
  const x = (val: number) => 14 + ((val + span) / (2 * span)) * (W - 28);
  // Stable jitter, so the dots don't jump around on every render.
  const jit = (i: number, k: number) => (((i * 9301 + 49297 * k) % 233280) / 233280 - 0.5) * 12;
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const mw = mean(v.with), mo = mean(v.without);
  const unit = OUTCOMES[p.outcome].unit;
  const ticks = [-span * 0.66, 0, span * 0.66].map((t) => Math.round(t * 10) / 10);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`${p.nWith} days with and ${p.nWithout} without`}>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={x(t)} x2={x(t)} y1={8} y2={96} stroke="var(--bone)" strokeOpacity={t === 0 ? 0.2 : 0.08} />
          <text x={x(t)} y={112} fill="var(--bone-dim)" fontSize={9.5} textAnchor="middle">{t === 0 ? "your usual" : `${t > 0 ? "+" : "−"}${Math.abs(t)}`}</text>
        </g>
      ))}
      <text x={0} y={16} fill="var(--clay)" fontSize={9} letterSpacing={1.5}>WITH</text>
      <text x={0} y={60} fill="var(--bone-dim)" fontSize={9} letterSpacing={1.5}>WITHOUT</text>
      {v.without.map((d, i) => <circle key={`o${i}`} cx={x(d)} cy={78 + jit(i, 1)} r={2.6} fill="var(--bone)" fillOpacity={0.45} />)}
      {v.with.map((d, i) => <circle key={`w${i}`} cx={x(d)} cy={34 + jit(i, 2)} r={3.2} fill="var(--clay)" fillOpacity={0.9} />)}
      <line x1={x(mw)} x2={x(mw)} y1={22} y2={46} stroke="var(--clay)" strokeWidth={1.6} />
      <line x1={x(mo)} x2={x(mo)} y1={66} y2={90} stroke="var(--bone)" strokeWidth={1.6} />
      <text x={(x(mw) + x(mo)) / 2} y={58} fill="var(--clay)" fontSize={12} fontFamily="var(--serif)" fontStyle="italic" textAnchor="middle">
        {p.diff > 0 ? "+" : "−"}{Math.abs(p.diff)} {unit === "points" ? "" : unit}
      </text>
    </svg>
  );
}

/** The strongest pattern, set as a dark plate with its dot chart. */
export function PatternPlate({ p, n = 1 }: { p: Pattern; n?: number }) {
  const h = plateLine(p);
  return (
    <section className="plate">
      <div className="cap">Plate {ROMAN[n - 1] ?? n} · {OUTCOMES[p.outcome].label}</div>
      <h2>{h.lead} <em>{h.em}</em>{h.tail}</h2>
      <DotStrip p={p} />
      <p className="foot">{p.nWith} days with · {p.nWithout} without · adjusted for cycle phase · a pattern, not a verdict</p>
      {p.alongside && <p className="foot">Often on the same days as {p.alongside.toLowerCase()}, which may be doing it.</p>}
    </section>
  );
}

function Effect({ p }: { p: Pattern }) {
  const o = OUTCOMES[p.outcome];
  const max = o.minEffect * 4;
  const w = Math.min(50, (Math.abs(p.diff) / max) * 50);
  const tone = p.good === true ? "up" : p.good === false ? "down" : "";
  const amt = `${p.diff > 0 ? "+" : "−"}${Math.abs(p.diff).toFixed(o.digits)}${p.outcome === "sleep" ? "" : ` ${o.unit}`}`;
  return (
    <div className="eff">
      <em className={tone}>{amt}</em>
      <div className="axis"><i style={{ left: p.diff > 0 ? "50%" : `${50 - w}%`, width: `${w}%`, background: tone === "up" ? "var(--positive)" : tone === "down" ? "var(--caution)" : "var(--muted)" }} /></div>
    </div>
  );
}

/** Everything after the plate: each pattern as a row with its push, then what's still being learned. */
export function Noticed({ skip, result }: { skip?: Pattern; result: ReturnType<typeof usePatterns> }) {
  const [filter, setFilter] = useState<OutcomeKey | "all">("all");
  const [showAll, setShowAll] = useState(false);
  const rest = result.patterns.filter((p) => p !== skip);
  const list = rest.filter((p) => filter === "all" || p.outcome === filter);
  const shown = showAll ? list : list.slice(0, 6);
  const building = result.tracking.filter((t) => t.needed > 0 && t.kind !== "food").slice(0, 8);
  const ready = result.tracking.filter((t) => t.needed === 0).length;

  return (
    <section>
      <div className="sechead"><h3>{skip ? <>Also <em>noticed</em></> : <>What moves <em>your numbers</em></>}</h3></div>
      {rest.length > 2 && (
        <div className="tabs" role="tablist" style={{ marginBottom: 10 }}>
          {FILTERS.map((f) => <button key={f.key} role="tab" aria-selected={filter === f.key} onClick={() => setFilter(f.key)}>{f.label}</button>)}
        </div>
      )}
      {shown.length > 0 && (
        <div className="noticed">
          {shown.map((p) => (
            <div key={p.key + p.outcome} className="nrow" title={patternLine(p)}>
              <div>
                <b>{p.kind === "pair" ? `${p.label.replace(" + ", " & ")}, together` : p.label}</b>
                <p>{OUTCOMES[p.outcome].label}{p.outcome !== "weight" ? ", next night" : ""} · {p.nWith} days{p.alongside ? ` · often with ${p.alongside.toLowerCase()}` : ""}</p>
              </div>
              <Effect p={p} />
            </div>
          ))}
        </div>
      )}
      {list.length > shown.length && <button className="link-btn" style={{ marginTop: 10 }} onClick={() => setShowAll(true)}>{list.length - shown.length} more</button>}
      {result.patterns.length === 0 && (
        <p className="note" style={{ marginTop: 0 }}>
          {ready > 0
            ? `Nothing stands out yet across the ${ready} things with enough days. That's useful too: they aren't moving your numbers much.`
            : `Tap a few labels each day. Each one needs ${MIN_WITH} days, plus days without, before I can compare.`}
        </p>
      )}
      {building.length > 0 && (
        <div className="learning">
          <span className="cap">Still learning</span>
          {building.map((t) => <span key={t.key}>{t.label} · {t.needed} more {t.needed === 1 ? "day" : "days"}</span>)}
        </div>
      )}
      <p className="tiny muted" style={{ marginTop: 10 }}>
        Days with each tag, food or workout against days without, on the next night's Oura numbers and next morning's weigh-in, adjusted for your cycle. Patterns, not proof of a cause.
      </p>
    </section>
  );
}

/** Kept for any older import: the plate and the list together. */
export function PatternsCard() {
  const { role } = useStore();
  const result = usePatterns();
  if (role === "partner") return null;
  const top = result.patterns[0];
  return <>{top && <PatternPlate p={top} />}<Noticed skip={top} result={result} /></>;
}
