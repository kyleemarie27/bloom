import { useMemo, useState } from "react";
import { tempDeltaF } from "../../shared/units";
import { phaseFor } from "../../shared/cycle";
import { addDays, localToday } from "../../shared/dates";
import { useStore } from "../lib/store";

type Key = "sleepScore" | "hrv" | "tempDev";
const METRICS: { key: Key; label: string; fmt: (v: number) => string; unit: string }[] = [
  { key: "sleepScore", label: "Sleep", fmt: (v) => String(Math.round(v)), unit: "" },
  { key: "hrv", label: "HRV", fmt: (v) => String(Math.round(v)), unit: "ms" },
  { key: "tempDev", label: "Temp", fmt: (v) => tempDeltaF(v), unit: "" },
];
const PHASE_COLOR: Record<string, string> = {
  menstrual: "var(--period)", follicular: "color-mix(in srgb, var(--bone) 22%, transparent)", fertile: "var(--fertile)",
  ovulation: "var(--ovulation)", luteal: "var(--luteal)",
};
const RANGES = [30, 90] as const;

/** Her Oura nights as small multiples over one phase strip: sleep, HRV and temperature (heart and breathing rate have their own chart, HeartChart). */
export function Nights() {
  const { wearable, model } = useStore();
  const [span, setSpan] = useState<(typeof RANGES)[number]>(30);
  const today = localToday();
  const days = useMemo(() => Array.from({ length: span }, (_, i) => addDays(today, i - span + 1)), [today, span]);
  const byDate = useMemo(() => new Map(wearable.map((w) => [w.date, w])), [wearable]);
  const phases = useMemo(() => days.map((d) => {
    const p = phaseFor(d, model).phase;
    return p === "unknown" ? null : p.startsWith("tww") || p === "late" ? "luteal" : p;
  }), [days, model]);
  const metrics = METRICS.filter((m) => days.some((d) => typeof byDate.get(d)?.[m.key] === "number"));
  if (!metrics.length) return <OuraSyncLine />;

  const W = 340, H = 44, padX = 2;
  const x = (i: number) => padX + (i * (W - 2 * padX)) / (days.length - 1);

  return (
    <section className="nights">
      <div className="sechead">
        <h3>Last <em>{span} nights</em></h3>
        <div className="seg">{RANGES.map((r) => <button key={r} aria-pressed={span === r} onClick={() => setSpan(r)}>{r}d</button>)}</div>
      </div>
      <OuraSyncLine />
      <svg viewBox={`0 0 ${W} 6`} width="100%" className="phase-strip" aria-hidden preserveAspectRatio="none">
        {phases.map((p, i) => p && <rect key={i} x={x(i) - (W / days.length) / 2} y={0} width={W / days.length + 0.4} height={6} fill={PHASE_COLOR[p] ?? "transparent"} />)}
      </svg>
      {metrics.map((m) => {
        const vals = days.map((d) => byDate.get(d)?.[m.key]);
        const nums = vals.filter((v): v is number => typeof v === "number");
        const mn = Math.min(...nums), mx = Math.max(...nums);
        const y = (v: number) => H - 4 - ((v - mn) / (mx - mn || 1)) * (H - 8);
        const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
        let path = "", pen = false;
        vals.forEach((v, i) => {
          if (typeof v !== "number") { pen = false; return; }
          path += `${pen ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`;
          pen = true;
        });
        const lastI = vals.map((v, i) => (typeof v === "number" ? i : -1)).filter((i) => i >= 0).at(-1)!;
        const last = vals[lastI] as number;
        return (
          <div key={m.key} className="night-row">
            <div className="nr-lab">
              <span className="cap">{m.label}</span>
              <b>{m.fmt(last)}{m.unit && <small> {m.unit}</small>}</b>
            </div>
            <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} preserveAspectRatio="none" aria-label={`${m.label}, last ${span} nights`}>
              <line x1={0} x2={W} y1={y(mean)} y2={y(mean)} className="nr-mean" />
              <path d={path} className="nr-line" vectorEffect="non-scaling-stroke" />
              <circle cx={x(lastI)} cy={y(last)} r={2.6} className="nr-dot" />
            </svg>
          </div>
        );
      })}
      <div className="legend nr-legend">
        <span><i style={{ background: "var(--period)" }} />Period</span>
        <span><i style={{ background: "var(--fertile)" }} />Fertile</span>
        <span><i style={{ background: "var(--luteal)" }} />Luteal</span>
        <span><i className="dash" />Your average</span>
      </div>
    </section>
  );
}

/** "Oura synced 7:02 AM · Sync now": a hard pull from Oura right where the nights are. */
function OuraSyncLine() {
  const { oura, syncOura } = useStore();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  if (!oura?.connected) return null;
  const when = oura.lastSync
    ? new Date(oura.lastSync).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
    : "";
  const run = async () => {
    setBusy(true); setErr("");
    try { await syncOura(true); } catch (e) { setErr(e instanceof Error ? e.message : "Sync didn't work"); } finally { setBusy(false); }
  };
  return (
    <p className="tiny muted oura-sync">
      {when ? `Oura synced ${when}` : "Oura not synced yet"}
      {" · "}
      <button className="sync-link" disabled={busy} onClick={run}>{busy ? "Syncing…" : "Sync now"}</button>
      {(err || oura.lastError) && <span className="oura-sync-err"> {err || `Last sync didn't work: ${oura.lastError}`}</span>}
    </p>
  );
}
