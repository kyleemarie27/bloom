import { useMemo, useState } from "react";
import { addDays, diffDays, localToday, prettyDate } from "../../shared/dates";
import { TERM_DAYS } from "../../shared/pregnancy";
import { periodMean, rollingMean, type WearableDay } from "../../shared/wearable";
import { useStore } from "../lib/store";

type Metric = { key: "rhr" | "resp"; label: string; unit: string; pick: (d: WearableDay) => number | null | undefined };
const show = (m: Metric, v: number) => (m.key === "resp" ? v.toFixed(1) : String(Math.round(v)));
const METRICS: Metric[] = [
  { key: "rhr", label: "Resting heart rate", unit: "bpm", pick: (d) => d.rhr },
  { key: "resp", label: "Breathing rate", unit: "/min", pick: (d) => d.respRate },
];

/**
 * Resting heart rate (Oura's lowest overnight) and breathing rate, one chart each: every night as a soft dot, a 7-night
 * trend line through them, and (in pregnancy) her own pre-pregnancy average dashed, with pregnancy
 * weeks along the bottom. A line of context says what's typical, never whether a value is "bad".
 */
export function HeartChart() {
  const { wearable, settings } = useStore();
  const preg = settings.pregnancy && !settings.pregnancy.ended ? settings.pregnancy : null;
  const lmp = preg ? addDays(preg.dueDate, -TERM_DAYS) : null;
  const today = localToday();
  const ranges = [
    { id: "30", label: "30d", from: addDays(today, -29) },
    { id: "90", label: "90d", from: addDays(today, -89) },
    ...(lmp ? [{ id: "preg", label: "Pregnancy", from: addDays(lmp, -14) }] : []),
  ];
  const [rangeId, setRangeId] = useState(lmp ? "preg" : "30");
  const range = ranges.find((r) => r.id === rangeId) ?? ranges[0];
  const dates = useMemo(() => {
    const n = diffDays(today, range.from) + 1;
    return Array.from({ length: n }, (_, i) => addDays(range.from, i));
  }, [today, range.from]);

  const shown = METRICS.filter((m) => wearable.some((d) => d.date >= range.from && typeof m.pick(d) === "number"));
  if (!shown.length) return null;

  return (
    <section className="heart-charts">
      <div className="sechead">
        <h3>Heart <em>&amp; breath</em></h3>
        <div className="seg">
          {ranges.map((r) => <button key={r.id} aria-pressed={r.id === range.id} onClick={() => setRangeId(r.id)}>{r.label}</button>)}
        </div>
      </div>
      {shown.map((m) => (
        <MetricChart key={m.key} metric={m} days={wearable} dates={dates} lmp={lmp} />
      ))}
      <p className="note heart-note">
        {preg
          ? "Early in pregnancy, both usually climb: breathing rate tends to peak around week 9 and then settle, while heart rate keeps rising slowly through the second and third trimesters. Single nights swing; the trend line is the part to watch."
          : "Single nights swing; the trend line is the part to watch. Both tend to rise a little after ovulation."}
      </p>
      <div className="legend nr-legend">
        <span><i style={{ background: "var(--brand)" }} />7-night trend</span>
        {preg && <span><i className="dash" />Before pregnancy</span>}
      </div>
    </section>
  );
}

function MetricChart({ metric, days, dates, lmp }: { metric: Metric; days: WearableDay[]; dates: string[]; lmp: string | null }) {
  const byDate = useMemo(() => new Map(days.map((d) => [d.date, metric.pick(d)])), [days, metric]);
  const trend = useMemo(() => rollingMean(days, metric.pick, dates), [days, metric, dates]);
  // Her own baseline: the 4 weeks before pregnancy started (how the Oura study normalized, too).
  const before = lmp ? periodMean(days, metric.pick, addDays(lmp, -28), addDays(lmp, -1)) : null;

  const vals = dates.map((d) => byDate.get(d)).filter((v): v is number => typeof v === "number");
  if (vals.length < 2) return null;
  const all = [...vals, ...(before != null ? [before] : [])];
  const span = Math.max(...all) - Math.min(...all) || 1;
  const step = metric.key === "resp" ? 0.5 : 1;
  const lo = Math.floor((Math.min(...all) - span * 0.1) / step) * step;
  const hi = Math.ceil((Math.max(...all) + span * 0.1) / step) * step;

  const W = 640, H = 170, pad = { l: 34, r: 8, t: 8, b: 26 };
  const x = (i: number) => pad.l + (i / Math.max(1, dates.length - 1)) * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - (v - lo) / (hi - lo)) * (H - pad.t - pad.b);
  const ticks = [lo, Math.round(((lo + hi) / 2) / step) * step, hi];

  let line = "";
  trend.forEach((v, i) => {
    if (v == null) return;
    line += `${i > 0 && trend[i - 1] != null ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)} `;
  });

  // Bottom axis: pregnancy weeks when the range is long enough, otherwise dates.
  const marks: { i: number; text: string }[] = [];
  const weekly = lmp && dates.length > 21;
  dates.forEach((d, i) => {
    if (weekly) {
      const ga = diffDays(d, lmp!);
      const every = dates.length > 120 ? 4 : dates.length > 60 ? 2 : 1;
      if (ga >= 0 && ga % 7 === 0 && (ga / 7) % every === 0) marks.push({ i, text: `${ga / 7}w` });
    } else if (i % Math.ceil(dates.length / 5) === 0) {
      marks.push({ i, text: prettyDate(d).replace(/,.*$/, "") });
    }
  });

  const lastI = dates.map((d, i) => (typeof byDate.get(d) === "number" ? i : -1)).filter((i) => i >= 0).at(-1)!;
  const last = byDate.get(dates[lastI]) as number;
  const avg = trend[trend.length - 1] ?? trend.filter((v): v is number => v != null).at(-1) ?? null;
  const axisY = H - pad.b;
  const startLine = lmp ? diffDays(lmp, dates[0]) : -1;

  return (
    <div className="heart-chart">
      <div className="heart-head">
        <span className="cap">{metric.label}</span>
        <span>
          <b>{show(metric, last)}</b><small> {metric.unit}</small>
          {avg != null && <small className="muted"> · 7-night {show(metric, avg)}</small>}
          {before != null && <small className="muted"> · before {show(metric, before)}</small>}
        </span>
      </div>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} width="100%" role="img"
        aria-label={`${metric.label}, ${dates.length} nights. Latest ${show(metric, last)} ${metric.unit}${avg != null ? `, 7-night average ${show(metric, avg)}` : ""}.`}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} stroke="var(--line)" />
            <text x={pad.l - 6} y={y(v) + 3} textAnchor="end">{step < 1 ? v.toFixed(1) : v}</text>
          </g>
        ))}
        {startLine > 0 && startLine < dates.length && (
          <g>
            <line x1={x(startLine)} x2={x(startLine)} y1={pad.t} y2={axisY} stroke="var(--muted)" strokeDasharray="2 4" opacity="0.6" />
          </g>
        )}
        {before != null && <line x1={pad.l} x2={W - pad.r} y1={y(before)} y2={y(before)} stroke="var(--muted)" strokeDasharray="5 4" />}
        {dates.map((d, i) => {
          const v = byDate.get(d);
          return typeof v === "number" ? (
            <circle key={d} cx={x(i)} cy={y(v)} r={dates.length > 90 ? 2 : 3} fill="var(--brand)" opacity="0.28">
              <title>{`${prettyDate(d, true)}: ${show(metric, v)} ${metric.unit}`}</title>
            </circle>
          ) : null;
        })}
        <path d={line} fill="none" stroke="var(--brand)" strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" />
        <circle cx={x(lastI)} cy={y(last)} r="4" fill="var(--brand)" stroke="var(--surface)" strokeWidth="2" />
        {marks.map((m) => (
          <text key={m.i} x={x(m.i)} y={H - 6} textAnchor={m.i === 0 ? "start" : "middle"}>{m.text}</text>
        ))}
      </svg>
    </div>
  );
}
