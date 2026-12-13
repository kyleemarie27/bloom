import type { Today } from "../../shared/cycle";
import { addDays, diffDays, prettyDate } from "../../shared/dates";
import { DEFAULT_WAIT_LIST } from "../../shared/types";
import { invitationFor } from "../content/invitations";
import { lhStartDate, signalsFor, surgeNote, waitListActive, windowDays, type WindowDay } from "../lib/cycleToday";
import { useStore } from "../lib/store";
import { TempSpark } from "./TempChart";

/** Today's invitation: the part of yourself today is good for, and one small ritual. */
export function InvitationCard({ info }: { info: Today }) {
  const { model } = useStore();
  const inv = invitationFor(info, model.afterLoss && info.cycle?.start === model.afterLoss.start ? model.afterLoss.start : null);
  if (!inv) return null;
  return (
    <div className={`card invite ph-${info.phase}`}>
      <div className="row between" style={{ alignItems: "baseline" }}>
        <h2 className="invite-name">🎁 {inv.name}</h2>
        <span className="tiny muted">today's invitation</span>
      </div>
      <p className="invite-ritual-line">{inv.ritual}</p>
    </div>
  );
}

/** "Protect the wait": your own list of things to skip from ovulation until your period. */
export function WaitListCard({ info }: { info: Today }) {
  const { settings } = useStore();
  const list = settings.waitList ?? DEFAULT_WAIT_LIST;
  if (!list.length || !info.ovulation) return null;
  const active = waitListActive(info);
  // No heads-up while ovulation is running late: the date isn't known yet.
  const soon = !active && !info.cycle?.ovulationDelayed && (info.phase === "fertile" || info.phase === "ovulation") && info.date >= addDays(info.ovulation, -3);
  if (!active && !soon) return null;
  if (soon) {
    return (
      <div className="card flat wait-soon small">
        <b>Your wait list starts {info.date === addDays(info.ovulation, -1) ? "tomorrow" : prettyDate(info.ovulation)}</b>
        <span className="muted">: {list.join(" · ")}</span>
      </div>
    );
  }
  return (
    <div className="card stack wait-card">
      <div className="section-title"><span className="ico" aria-hidden>🛡️</span>Protect the wait</div>
      <div className="chips">{list.map((x) => <span key={x} className="chip static wait-chip">{x}</span>)}</div>
    </div>
  );
}

/** The first cycle after a loss: where day 1 is, and why LH strips wait for a negative test. */
export function AfterLossCard({ info }: { info: Today }) {
  const { model, oura } = useStore();
  const a = model.afterLoss;
  if (!a || info.cycle?.start !== a.start) return null;
  return (
    <details className="card after-loss">
      <summary>
        <span className="section-title"><span className="ico" aria-hidden>🤍</span>Your first cycle back</span>
        <span className="small muted">Day 1 was {prettyDate(a.start)}. Tap for how Bloom handles this cycle.</span>
      </summary>
      <ul className="tips" style={{ marginTop: 10 }}>
        <li>
          {a.negativeTest
            ? `You logged a negative pregnancy test on ${prettyDate(a.negativeTest)}, so LH strips count from then on.`
            : "Pregnancy hormone (hCG) can take a few weeks to clear, and it can turn LH strips positive. Take a pregnancy test first and log it as Negative; then Bloom trusts your LH strips."}
          {a.ignoredPeaks.length > 0 && ` Bloom set aside ${a.ignoredPeaks.length === 1 ? "an LH peak" : `${a.ignoredPeaks.length} LH peaks`} from before that.`}
        </li>
        <li>Ovulation can come back as soon as 2–4 weeks after a loss. Fertile mucus is usually the first sign.</li>
        <li>
          {oura?.connected
            ? "Your Oura temperature is the best proof this cycle: a rise that holds for 3 nights confirms you ovulated."
            : "Connecting Oura helps most this cycle: a temperature rise that holds for 3 nights confirms ovulation."}
        </li>
        <li>This first cycle is often longer or shorter than usual. Bloom leaves it out of your averages.</li>
        <li className="muted">If day 1 is off, change the date in Settings → Pregnancy.</li>
      </ul>
    </details>
  );
}

/** Mucus, LH, temperature and timing at a glance, plus the fertile window as seven cells. */
export function SignalsCard({ info }: { info: Today }) {
  const { model, lhTests, dayLogs, byDate, oura } = useStore();
  const signals = signalsFor(info, model, lhTests, dayLogs, byDate, !!oura?.connected);
  const days = windowDays(info, model, lhTests, byDate);
  return (
    <div className={`card stack ph-${info.phase}`}>
      <div className="section-title"><span className="ico" aria-hidden>📍</span>Your signals</div>
      {surgeNote(info) && (
        <details className="why">
          <summary className="small muted">Why?</summary>
          <p className="small">{surgeNote(info)}</p>
        </details>
      )}
      <div className="signals">
        {signals.map((s) => (
          <div key={s.key} className={`signal${s.on ? " on" : ""}`}>
            <div className="tiny muted">{s.label}</div>
            <b>{s.value}</b>
            {s.spark && <TempSpark values={s.spark.values} highFrom={s.spark.highFrom} />}
            <div className="tiny muted">{s.note}</div>
          </div>
        ))}
      </div>
      {days.length > 0 && (
        <div>
          <div className="tiny muted" style={{ marginBottom: 6 }}>
            {info.cycle?.ovulationDelayed ? "Earliest possible window · moves with your readings" : `Fertile window${info.ovulationConfirmed ? "" : " (estimated)"}`} · ★ best days
          </div>
          <WindowStrip days={days} />
        </div>
      )}
    </div>
  );
}

/** The whole plan for the cycle, in one place. Open early in the cycle, folded later. */
export function PlanCard({ info }: { info: Today }) {
  const { model } = useStore();
  const lhDay = lhStartDate(info);
  const unsureLh = !!model.afterLoss && info.cycle?.start === model.afterLoss.start && !model.afterLoss.negativeTest;
  return (
    <details className="card plan">
      <summary>
        <span className="section-title"><span className="ico" aria-hidden>🧭</span>Your plan this cycle</span>
        
      </summary>
      <div className="stack" style={{ marginTop: 12, gap: 12 }}>
        <div>
          <b>Three signs, in the order they show up</b>
          <ol className="tips plan-list">
            <li>
              <b>Mucus gets wetter.</b> Sticky, then creamy, then watery, then clear and stretchy like egg white.
              <span className="why"> Egg white means your best days are here, often before LH peaks.</span>
            </li>
            <li>
              <b>LH goes Low → High → Peak.</b>{" "}
              {unsureLh ? "This cycle, take a pregnancy test first, then start strips." : lhDay ? `Start strips on ${prettyDate(lhDay)}, once a day.` : "Start strips around day 10, once a day."}{" "}
              Once you see High, test twice a day (around 10am and 8pm).
              <span className="why"> Ovulation follows a Peak by about 12–36 hours.</span>
            </li>
            <li>
              <b>Temperature rises and stays up.</b> Three nights in a row on your Oura.
              <span className="why"> That's the proof you ovulated. It shows up after the fact, so it confirms; it doesn't time.</span>
            </li>
          </ol>
        </div>
        <div>
          <b>The timing rule</b>
          <p className="small" style={{ marginTop: 4 }}>
            Have sex every 1–2 days from the first fertile mucus or the day your window opens
            {info.fertileStart ? ` (around ${prettyDate(info.fertileStart)})` : ""}, until the day after your LH peak.
            <span className="why"> Sperm live up to 5 days, so the days before ovulation matter most. Every other day works about as well as every day.</span>
          </p>
        </div>
        <div>
          <b>Then your part is done</b>
          <p className="small" style={{ marginTop: 4 }}>
            Your wait list starts on ovulation day.
            {info.testDate ? ` Test on ${prettyDate(info.testDate)} (12 days after ovulation) with first-morning urine.` : ""}
            {info.ovulationConfirmed ? "" : " Dates move once your LH peak or temperature confirms ovulation."}
          </p>
        </div>
      </div>
    </details>
  );
}

/** The fertile window as seven day cells: ♥ when sex was logged, ★ on the best days, an LH dot. */
export function WindowStrip({ days }: { days: WindowDay[] }) {
  return (
    <div className="window-strip" role="list">
      {days.map((d) => (
        <div
          key={d.date}
          role="listitem"
          className={`wday${d.best ? " best" : ""}${d.today ? " today" : ""}${d.future ? " future" : ""}`}
          aria-label={`${prettyDate(d.date, true)}${d.love ? ", sex logged" : ""}${d.lh ? `, LH ${d.lh}` : ""}${d.best ? ", best day" : ""}`}
        >
          <span className="tiny">{prettyDate(d.date, true).split(",")[0].slice(0, 2)}</span>
          <span className="wnum">{Number(d.date.slice(8))}</span>
          <span className="wmarks">
            {d.love ? "♥" : d.best ? "★" : "·"}
            {d.lh && <i className={`wlh lh-${d.lh}`} />}
          </span>
        </div>
      ))}
    </div>
  );
}

/** Where today sits in the cycle: period, fertile window, ovulation and a today marker on one bar. */
export function CycleBar({ info }: { info: Today }) {
  const { model } = useStore();
  if (!info.cycle || !info.cycleDay || !info.fertileStart || !info.fertileEnd || !info.ovulation) return null;
  const c = info.cycle;
  const start = c.start;
  // The open cycle runs to the predicted period, which moves when ovulation is late.
  const len = Math.max(c.length ?? (info.nextPeriod ? diffDays(info.nextPeriod, start) : model.avgCycleLength), info.cycleDay);
  const pct = (d: string, extra = 0) => `${Math.min(100, Math.max(0, ((diffDays(d, start) + extra) / len) * 100))}%`;
  const width = (a: string, b: string) => `${Math.min(100, ((diffDays(b, a) + 1) / len) * 100)}%`;
  // After a sputtered surge, the band is the whole expected range, not a single estimated window.
  const band = c.restart && !info.ovulationConfirmed ? { from: c.restart.earliest, to: c.restart.latest } : { from: info.fertileStart, to: info.fertileEnd };
  const ovState = info.ovulationConfirmed ? "done" : c.surgeStatus === "pending" ? "checking" : "expected";
  return (
    <div className="cycle-track" aria-label={`Cycle day ${info.cycleDay} of about ${len}`}>
      <div className="cycle-bar story">
        <div className={`f${c.restart && !info.ovulationConfirmed ? " range" : ""}`} style={{ left: pct(band.from), width: width(band.from, band.to) }} />
        <div className="p" style={{ left: 0, width: width(start, c.periodEnd) }} />
        {c.failedSurges.map((d) => <span key={d} className="mk fizzled" style={{ left: pct(d, 0.5) }} title={`Surge ${prettyDate(d)} · faded`}>✕</span>)}
        {!(c.restart && !info.ovulationConfirmed) && <span className={`mk ov ${ovState}`} style={{ left: pct(info.ovulation, 0.5) }} title={`Ovulation ${ovState === "done" ? "confirmed" : ovState === "checking" ? "being checked" : "expected"} ${prettyDate(info.ovulation)}`} />}
        <div className="now" style={{ left: pct(info.date, 0.5) }} />
      </div>
      <div className="story-key tiny muted">
        <span>Day {info.cycleDay}</span>
        {c.failedSurges.length > 0 && <span><b className="k fizzled">✕</b> surge faded</span>}
        <span><b className={`k ov ${ovState}`} /> {ovState === "done" ? "ovulated" : ovState === "checking" ? "checking" : "expected"}</span>
        <span>~{len} days</span>
      </div>
    </div>
  );
}
