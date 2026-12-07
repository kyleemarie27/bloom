import { useMemo, useState } from "react";
import { timeline } from "../../shared/cycle";
import { addDays, diffDays, localToday, parseISO } from "../../shared/dates";
import { activePregnancy, lmpForDueDate } from "../../shared/pregnancy";
import { useStore } from "../lib/store";
import { MovementCalendar } from "../components/MovementCalendar";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function CalendarPage({ view }: { view?: string }) {
  const { model, dayLogs, lhTests, byDate, settings, prediction, goals } = useStore();
  const movement = view === "movement" && !!goals;
  const preg = activePregnancy(settings);
  const lmp = preg ? lmpForDueDate(preg.dueDate) : null;
  const appts = new Set(preg?.appointments.map((a) => a.date));
  const today = localToday();
  const [cursor, setCursor] = useState(() => today.slice(0, 7) + "-01");
  const first = parseISO(cursor);
  const gridStart = addDays(cursor, -first.getUTCDay());
  const days = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  const marks = useMemo(() => {
    const m = timeline(model, dayLogs, days[0], days[41]);
    // The current cycle follows the prediction (which reads all the evidence), not the averages.
    const cur = model.cycles.at(-1);
    if (prediction && cur && !preg) {
      // Clear everything the averages projected from this cycle on (logged bleeding stays): one source of
      // truth, so there's never a second "next period" from the engine next to the prediction's.
      for (const d of days) {
        if (d < cur.start) continue;
        const x = m.get(d);
        if (x) m.set(d, { period: x.period });
      }
      const span = (a: string, b: string, mark: Record<string, boolean>) => {
        for (let d = a; d <= b; d = addDays(d, 1)) m.set(d, { ...m.get(d), ...mark });
      };
      if (prediction.backup) span(prediction.backup.start, prediction.backup.end, { backup: true });
      span(prediction.likely.start, prediction.likely.end, { fertile: true });
      if (prediction.ovulationDate && prediction.ovulation !== "not_yet") {
        m.set(prediction.ovulationDate, { ...m.get(prediction.ovulationDate), ovulation: true, ovulationConfirmed: prediction.ovulation === "confirmed" });
      }
      if (prediction.period) span(prediction.period.start, prediction.period.end, { predictedPeriod: true });
      // Later cycles: projected from the predicted period, at her usual length.
      const ovDay = model.typicalOvulationDay ?? model.avgCycleLength - model.avgLutealLength + 1;
      let start = prediction.period?.start ?? addDays(prediction.ovulationDate ?? prediction.likely.end, model.avgLutealLength);
      for (let n = 0; n < 6 && start <= days[41]; n++) {
        if (n > 0 || !prediction.period) {
          for (let i = 0; i < model.avgPeriodLength; i++) {
            const d = addDays(start, i);
            if (d >= days[0] && d <= days[41] && !m.get(d)?.period) m.set(d, { ...m.get(d), predictedPeriod: true });
          }
        }
        const ov = addDays(start, ovDay - 1);
        for (let i = -5; i <= 1; i++) {
          const d = addDays(ov, i);
          if (d >= days[0] && d <= days[41]) m.set(d, { ...m.get(d), fertile: true });
        }
        if (ov >= days[0] && ov <= days[41]) m.set(ov, { ...m.get(ov), ovulation: true });
        start = addDays(start, model.avgCycleLength);
      }
    }
    return m;
  }, [model, dayLogs, days[0], prediction, preg]);
  const lhByDate = useMemo(() => {
    const m = new Map<string, string>();
    const rank = { low: 0, high: 1, peak: 2 };
    for (const t of lhTests) {
      const cur = m.get(t.date) as keyof typeof rank | undefined;
      if (!cur || rank[t.level] > rank[cur]) m.set(t.date, t.level);
    }
    return m;
  }, [lhTests]);

  const shift = (n: number) => {
    const d = parseISO(cursor);
    d.setUTCMonth(d.getUTCMonth() + n);
    setCursor(d.toISOString().slice(0, 10));
  };

  return (
    <div className="stack calendar-page" style={{ gap: 22 }}>
      <header className="mast-page">
        <div className="row between">
          <button className="link-btn cap" onClick={() => shift(-1)} aria-label="Previous month">‹ {MONTHS[(first.getUTCMonth() + 11) % 12].slice(0, 3)}</button>
          {cursor.slice(0, 7) !== today.slice(0, 7) && <button className="link-btn cap" onClick={() => setCursor(today.slice(0, 7) + "-01")}>Today</button>}
          <button className="link-btn cap" onClick={() => shift(1)} aria-label="Next month">{MONTHS[(first.getUTCMonth() + 1) % 12].slice(0, 3)} ›</button>
        </div>
        <h1 className="display">{MONTHS[first.getUTCMonth()]} <em>{first.getUTCFullYear()}</em></h1>
      </header>
      {goals && (
        <div className="tabs" role="tablist" style={{ alignSelf: "center" }}>
          <button role="tab" aria-selected={!movement} onClick={() => (window.location.hash = "#/calendar")}>Cycle</button>
          <button role="tab" aria-selected={movement} onClick={() => (window.location.hash = "#/calendar/movement")}>Movement</button>
        </div>
      )}
      {movement ? <MovementCalendar cursor={cursor} /> : <>
      <div>
        <div className="cal">
          {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => <div key={i} className="dow">{d}</div>)}
          {days.map((d) => {
            const m = marks.get(d) ?? {};
            const log = byDate.get(d);
            const lh = lhByDate.get(d);
            const sinceLmp = lmp ? diffDays(d, lmp) : -1;
            const weekStart = lmp && sinceLmp >= 28 && sinceLmp <= 294 && sinceLmp % 7 === 0;
            const pregBleed = log?.preg?.bleeding && log.preg.bleeding !== "none";
            const band = (x?: { fertile?: boolean; ovulation?: boolean; ovulationConfirmed?: boolean; backup?: boolean }) => !!x && !preg && (x.fertile || (x.ovulation && !x.ovulationConfirmed) || x.backup);
            const inBand = band(m) && !m.period;
            const cls = [
              inBand && "band",
              inBand && (!band(marks.get(addDays(d, -1))) || parseISO(d).getUTCDay() === 0) && "band-start",
              inBand && (!band(marks.get(addDays(d, 1))) || parseISO(d).getUTCDay() === 6) && "band-end",
              d.slice(0, 7) !== cursor.slice(0, 7) && "out",
              d === today && "today",
              lmp && d > lmp && sinceLmp >= 0 ? (m.period || pregBleed ? "period" : sinceLmp <= 294 ? "preg" : "") : m.period ? "period" : m.ovulation && m.ovulationConfirmed ? "ovulation" : m.predictedPeriod ? "pperiod" : m.fertile || m.ovulation ? "fertile" : m.backup ? "backup" : "",
            ].filter(Boolean).join(" ");
            return (
              <button key={d} className={cls} onClick={() => (window.location.hash = `#/day/${d}`)} aria-label={d}>
                <span>{parseISO(d).getUTCDate()}</span>
                {weekStart && <span className="wk-label">{sinceLmp / 7}w</span>}
                <span className="marks">
                  {appts.has(d) && <span className="m-appt" />}
                  {log?.intercourse && <span className="m-love">♥</span>}
                  {lh && lh !== "low" && <span className="m-lh" style={{ background: "var(--high)" }} />}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      {preg ? (
        <div className="legend">
          <span><i style={{ background: "var(--preg-soft)" }} />Pregnant</span>
          <span><span className="tiny">12w</span>Start of a week</span>
          <span><i style={{ background: "var(--preg)", borderRadius: 99, width: 8, height: 8 }} />Appointment</span>
          <span><i style={{ background: "var(--period)" }} />Bleeding logged</span>
        </div>
      ) : <div className="legend">
        <span><i style={{ background: "var(--period)" }} />Period</span>
        <span><i className="dash-period" />Predicted period</span>
        <span><i style={{ background: "color-mix(in srgb, var(--fertile) 28%, var(--bg))" }} />Ovulation likely</span>
        <span><i className="dash-fertile" />Backup window</span>
        <span><i style={{ background: "var(--ovulation)" }} />Ovulation</span>
        <span><span style={{ color: "var(--brand)" }}>♥</span>Sex</span>
        <span><i style={{ background: "var(--high)", borderRadius: 99, width: 8, height: 8 }} />LH high or peak</span>
      </div>}
      </>}
      {!preg && !movement && <CycleDates />}
    </div>
  );
}

/** The dates that matter this cycle, as a short ledger under the month. */
function CycleDates() {
  const { model, prediction } = useStore();
  const cur = model.cycles.at(-1);
  if (!cur) return null;
  const fmt = (d: string) => new Date(d + "T12:00:00").toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
  const span = (a: string, b: string) => (a === b ? fmt(a) : `${fmt(a)} – ${fmt(b).replace(/^\w+, /, "")}`);
  const rows: [string, string][] = [["Period began", fmt(cur.start)]];
  if (prediction) {
    rows.push(["Fertile window", span(addDays(prediction.likely.start, -5), prediction.likely.end)]);
    rows.push([prediction.ovulation === "confirmed" ? "Ovulated" : prediction.ovulation === "likely_happened" ? "Probably ovulated" : "Ovulation likely",
      prediction.ovulationDate && prediction.ovulation !== "not_yet" ? fmt(prediction.ovulationDate) : span(prediction.likely.start, prediction.likely.end)]);
    if (prediction.period) rows.push(["Next period", span(prediction.period.start, prediction.period.end)]);
  }
  return (
    <section>
      <div className="sechead"><h3>This <em>cycle</em></h3></div>
      <div className="ledger">
        {rows.map(([k, v]) => <div key={k}><span className="cap">{k}</span><b>{v}</b></div>)}
      </div>
    </section>
  );
}
