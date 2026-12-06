import { useMemo, useState } from "react";
import { addDays, localToday } from "../../shared/dates";
import { dayItems, intakeByDay, totals } from "../../shared/food";
import { TARGET_RULES, type Targets } from "../../shared/targets";
import { useStore } from "../lib/store";

const n = (v: number) => Math.round(v).toLocaleString();
const signed = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : "±"}${n(Math.abs(v))}`;
const DOW = ["S", "M", "T", "W", "T", "F", "S"];

/**
 * Energy in (her food log) against energy out (resting burn plus Oura's movement), and how today's
 * movement moves today's need. The numbers come from the server's targets (shared/targets.ts); this
 * only lays them out.
 */
export function Energy({ t }: { t: Targets }) {
  const { meals, wearable, targets, syncOura, oura } = useStore();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const today = localToday();
  const eaten = totals(dayItems(meals, today)).kcal;
  const p = t.parts;
  const need = t.kcal;
  const scale = Math.max(t.rangeHigh, eaten, need) * 1.05;

  // Oura's active calories so far, against what a usual day has by this hour.
  const activeSoFar = wearable.find((w) => w.date === today)?.activeKcal ?? null;
  const hour = new Date().getHours() + new Date().getMinutes() / 60;
  const { dayStartHour: a, dayEndHour: b, activityDiscount } = TARGET_RULES;
  const usualRaw = p.activityKcal / activityDiscount;
  const usualByNow = Math.round(usualRaw * Math.min(1, Math.max(0, (hour - a) / (b - a))));
  const vsUsual = activeSoFar != null ? activeSoFar - usualByNow : null;

  const digestion = p.formulaBurnKcal - p.restingKcal - p.activityKcal;
  const tuned = p.burnKcal - p.formulaBurnKcal;
  const floorHold = need - (p.burnKcal + p.todayAdjustKcal + p.modeAdjustKcal);
  const rows: { label: string; sub?: string; v: number; show: boolean; sign?: boolean }[] = [
    { label: "Resting", sub: `from ${Math.round(p.leanKg * 2.20462)} lb lean mass${p.leanEstimated ? " (estimated)" : ""}`, v: p.restingKcal, show: true },
    { label: "Usual movement", sub: "your 14-day Oura average, less 25%", v: p.activityKcal, show: true, sign: true },
    { label: "Digestion", v: digestion, show: true, sign: true },
    { label: "Tuned to you", sub: "from your food log and weight trend", v: tuned, show: Math.abs(tuned) >= 10, sign: true },
    { label: "Today's movement", sub: activeSoFar != null ? `Oura ${n(activeSoFar)} active so far · usual by now ${n(usualByNow)}` : "waiting on Oura", v: p.todayAdjustKcal, show: true, sign: true },
    { label: t.mode === "pregnancy" ? "Pregnancy" : "Gentle deficit", v: p.modeAdjustKcal, show: p.modeAdjustKcal !== 0, sign: true },
    { label: "Held at your floor", v: floorHold, show: floorHold >= 10, sign: true },
  ];

  const week = useMemo(() => {
    const intake = intakeByDay(meals);
    const out = new Map((targets?.history ?? []).map((h) => [h.date, h.outKcal]));
    out.set(today, p.burnKcal + p.todayAdjustKcal);
    return Array.from({ length: 7 }, (_, i) => {
      const d = addDays(today, i - 6);
      // A day with no saved target (the app wasn't opened) shows her usual burn, faintly.
      return { d, inK: intake.get(d) ?? 0, outK: out.get(d) ?? p.burnKcal, est: !out.has(d) };
    });
  }, [meals, targets, today, p.burnKcal, p.todayAdjustKcal]);
  const full = week.filter((w) => w.d < today && w.inK >= TARGET_RULES.completeDayKcal);
  const net = full.reduce((s, w) => s + w.inK - w.outK, 0);
  const wmax = Math.max(...week.map((w) => Math.max(w.inK, w.outK)), 1);

  const line = activeSoFar == null
    ? "Today's movement fills in as Oura syncs."
    : p.todayAdjustKcal >= 10 ? `You've moved more than usual by now, so today's need is up ${n(p.todayAdjustKcal)}.`
    : p.todayAdjustKcal <= -10 ? `A quieter day than usual so far; today's need is ${n(-p.todayAdjustKcal)} lower. It rises as you move.`
    : "About your usual movement by now, so today's need is where it usually is.";

  const refresh = async () => {
    setBusy(true);
    try { await syncOura(true); } finally { setBusy(false); }
  };

  return (
    <div className="energy">
      <div className="en-bars">
        <div className="en-row">
          <span className="cap">In</span>
          <div className="en-track"><i className="in" style={{ width: `${(eaten / scale) * 100}%` }} /></div>
          <b>{n(eaten)}</b>
        </div>
        <div className="en-row">
          <span className="cap">Need</span>
          <div className="en-track">
            <i className="need" style={{ width: `${(need / scale) * 100}%` }} />
            {t.rangeHigh > need && <i className="range" style={{ left: `${(need / scale) * 100}%`, width: `${((t.rangeHigh - need) / scale) * 100}%` }} />}
          </div>
          <b>{n(need)}</b>
        </div>
      </div>
      <p className="en-line">{line}</p>
      <div className="en-actions">
        <button className="link-btn" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? "Hide" : "How today's need is built"}</button>
        {oura?.connected && <button className="link-btn" disabled={busy} onClick={refresh}>{busy ? "Syncing…" : "Sync Oura"}</button>}
      </div>
      {open && (
        <div className="en-detail">
          <div className="ledger en-ledger">
            {rows.filter((r) => r.show).map((r) => (
              <div key={r.label}>
                <span>{r.label}{r.sub && <small>{r.sub}</small>}</span>
                <b>{r.sign ? signed(r.v) : n(r.v)}</b>
              </div>
            ))}
            <div className="total"><span>Need today{t.rangeHigh > need && <small>up to {n(t.rangeHigh)} is still fine</small>}</span><b>{n(need)}</b></div>
          </div>
          <div className="en-week">
            <div className="cap">In and out, last 7 days</div>
            <svg viewBox="0 0 280 86" width="100%" aria-label="Energy in and out for the last 7 days">
              {week.map((w, i) => {
                const x = 8 + i * 39;
                const h = (v: number) => (v / wmax) * 62;
                return (
                  <g key={w.d}>
                    <rect x={x} y={68 - h(w.outK)} width={12} height={h(w.outK)} rx={2} className={w.est ? "out est" : "out"} />
                    <rect x={x + 14} y={68 - h(w.inK)} width={12} height={Math.max(0.5, h(w.inK))} rx={2} className={w.inK >= TARGET_RULES.completeDayKcal || w.d === today ? "in" : "in faint"} />
                    <text x={x + 13} y={82} textAnchor="middle" className={w.d === today ? "today" : ""}>{DOW[new Date(w.d + "T12:00:00").getDay()]}</text>
                  </g>
                );
              })}
            </svg>
            <div className="legend en-legend">
              <span><i className="out" />Out (resting + movement)</span><span><i className="in" />In (food log)</span>
            </div>
            {full.length >= 3 && (
              <p className="tiny muted">
                {full.length} logged days: {net < 0 ? `${n(-net)} kcal under your burn` : `${n(net)} kcal over your burn`}, roughly {Math.abs(net / TARGET_RULES.kcalPerLb).toFixed(1)} lb of tissue.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
