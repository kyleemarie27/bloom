import { useMemo, useState } from "react";
import { rateLabel, trendSeries } from "../../shared/body";
import { phaseFor, type Phase } from "../../shared/cycle";
import { addDays, diffDays, localToday, prettyDate } from "../../shared/dates";
import { useStore } from "../lib/store";

const PHASE_FILL: Partial<Record<Phase, string>> = {
  menstrual: "var(--period-soft)",
  follicular: "var(--follicular-soft)",
  fertile: "var(--fertile-soft)",
  ovulation: "var(--fertile-soft)",
  tww_early: "var(--luteal-soft)", tww_mid: "var(--luteal-soft)", tww_late: "var(--luteal-soft)", late: "var(--luteal-soft)",
};

/**
 * Insights → Weight: each morning's reading as a dot, the 7-day average as the line, the set point's
 * band shaded and the weight-loss target dashed. Cycle phases sit behind it as light color, so a
 * water swing before a period reads as the cycle, not as fat.
 */
export function WeightCard() {
  const { weights, weight, goals, model } = useStore();
  const [range, setRange] = useState(90);
  const today = localToday();
  const from = addDays(today, -(range - 1));
  const pts = useMemo(() => trendSeries(weights, from, today), [weights, from, today]);
  if (!goals) return null;
  const lose = goals.find((g) => g.kind === "lose" && g.active);
  const keep = goals.find((g) => g.kind === "maintain" && g.active);
  const rate = rateLabel(weight.rate);

  return (
    <div className="card stack">
      <div className="row between wrap">
        <h2>Weight</h2>
        <div className="tabs" role="tablist">
          {[30, 90, 365].map((r) => <button key={r} role="tab" aria-selected={range === r} onClick={() => setRange(r)}>{r === 365 ? "1 yr" : `${r} d`}</button>)}
        </div>
      </div>
      {weights.length === 0 ? (
        <p className="muted small">Log your weight on Today a few mornings a week and your trend shows up here.</p>
      ) : (
        <>
          <p className="small">
            {weight.avg !== null ? <>7-day average <b>{weight.avg} lb</b></> : "Log 3 mornings in a week for a 7-day average"}
            {rate && <> · {rate} over the last 2 weeks</>}
          </p>
          <Chart pts={pts} from={from} days={range} band={keep && keep.bandLow !== null && keep.bandHigh !== null ? [keep.bandLow, keep.bandHigh] : null}
            target={lose && !lose.ended ? lose.target : null} phaseOf={(d) => phaseFor(d, model).phase} />
          <div className="legend tiny">
            <span><i style={{ background: "var(--brand)", borderRadius: 99, width: 8, height: 8 }} />Morning weigh-in</span>
            <span><i style={{ background: "var(--ink)", height: 3 }} />7-day average</span>
            {keep && <span><i style={{ background: "var(--follicular-soft)", border: "1px solid var(--follicular)" }} />Set point band</span>}
            <span><i style={{ background: "var(--luteal-soft)" }} />Cycle phase</span>
            <a href={`#/ask/${encodeURIComponent("How is my weight trend going, and how much of it is my cycle?")}`}>Ask about this →</a>
          </div>
        </>
      )}
    </div>
  );
}

function Chart({ pts, from, days, band, target, phaseOf }: {
  pts: { date: string; lb: number | null; avg: number | null }[];
  from: string;
  days: number;
  band: [number, number] | null;
  target: number | null;
  phaseOf: (d: string) => Phase;
}) {
  const W = 640, H = 220;
  const pad = { l: 40, r: 8, t: 10, b: 24 };
  const vals = pts.flatMap((p) => [p.lb, p.avg]).filter((v): v is number => v !== null).concat(band ?? [], target !== null ? [target] : []);
  if (!pts.some((p) => p.lb !== null)) return <p className="muted small">No weigh-ins in this range.</p>;
  const lo = Math.floor(Math.min(...vals) - 1);
  const hi = Math.ceil(Math.max(...vals) + 1);
  const x = (i: number) => pad.l + (i / Math.max(1, days - 1)) * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - (v - lo) / (hi - lo)) * (H - pad.t - pad.b);
  const step = Math.max(1, Math.round((hi - lo) / 4));
  const ticks: number[] = [];
  for (let v = lo; v <= hi; v += step) ticks.push(v);
  let path = "";
  pts.forEach((p, i) => {
    if (p.avg === null) return;
    const joined = i > 0 && pts[i - 1].avg !== null;
    path += `${joined ? "L" : "M"}${x(i).toFixed(1)},${y(p.avg).toFixed(1)} `;
  });
  // Phase background: one rect per run of days in the same phase.
  const runs: { a: number; b: number; phase: Phase }[] = [];
  pts.forEach((p, i) => {
    const ph = phaseOf(p.date);
    const last = runs.at(-1);
    if (last && last.phase === ph) last.b = i;
    else runs.push({ a: i, b: i, phase: ph });
  });
  const colW = (W - pad.l - pad.r) / Math.max(1, days - 1);
  const labelEvery = days <= 30 ? 7 : days <= 90 ? 21 : 60;
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`Weight over the last ${days} days`}>
      {runs.map((r) => PHASE_FILL[r.phase] && (
        <rect key={r.a} x={x(r.a) - colW / 2} y={pad.t} width={(r.b - r.a + 1) * colW} height={H - pad.t - pad.b} fill={PHASE_FILL[r.phase]} opacity="0.4" />
      ))}
      {band && (
        <g>
          <rect x={pad.l} y={y(band[1])} width={W - pad.l - pad.r} height={y(band[0]) - y(band[1])} fill="var(--follicular-soft)" opacity="0.95" />
          {band.map((v) => <line key={v} x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} stroke="var(--follicular)" strokeWidth="1" opacity="0.6" />)}
          <text x={W - pad.r - 4} y={y(band[1]) + 12} textAnchor="end" style={{ fill: "var(--follicular)", fontSize: 11 }}>set point {band[0]}–{band[1]}</text>
        </g>
      )}
      {ticks.map((v) => (
        <g key={v}>
          <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} stroke="var(--line)" />
          <text x={pad.l - 6} y={y(v) + 3} textAnchor="end">{v}</text>
        </g>
      ))}
      {target !== null && <line x1={pad.l} x2={W - pad.r} y1={y(target)} y2={y(target)} stroke="var(--follicular)" strokeDasharray="5 4" />}
      {pts.map((p, i) => p.lb !== null && (
        <circle key={p.date} cx={x(i)} cy={y(p.lb)} r={days > 120 ? 2.2 : 3.5} fill="var(--brand)" opacity="0.55">
          <title>{`${prettyDate(p.date, true)}: ${p.lb} lb${p.avg !== null ? ` (7-day average ${p.avg})` : ""}`}</title>
        </circle>
      ))}
      <path d={path} fill="none" stroke="var(--ink)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
      {pts.map((p, i) => (diffDays(p.date, from) % labelEvery === 0 ? <text key={`t${i}`} x={x(i)} y={H - 6} textAnchor={i === 0 ? "start" : "middle"}>{prettyDate(p.date)}</text> : null))}
    </svg>
  );
}
