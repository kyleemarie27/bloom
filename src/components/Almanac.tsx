import { useId, useMemo, useState, type ReactNode } from "react";
import { tempDeltaF } from "../../shared/units";
import { phaseFor, type Today } from "../../shared/cycle";
import { addDays, diffDays, localToday } from "../../shared/dates";
import { dayItems, fiberTargetG, intakeByDay, totals } from "../../shared/food";
import { energyBalance } from "../../shared/balance";
import { trendSeries } from "../../shared/body";
import { activePregnancy } from "../../shared/pregnancy";
import type { Prediction } from "../../shared/prediction";
import { namesOf } from "../../shared/types";
import { clockLabel as clock, nextUp, type NextUp } from "../../shared/nextup";
import { BabyArt, SizeArt } from "./art";
import { readingFor } from "../content/reading";
import type { WeekContent } from "../content/pregnancy/types";
import type { Gestation } from "../../shared/pregnancy";
import type { Pregnancy } from "../../shared/types";
import { useStore } from "../lib/store";
import { Energy } from "./Energy";
import { CONFIDENCE_DOTS, CycleDetail, displayPhase, ovulationWords, predictionStatus } from "./Prediction";

/**
 * The Almanac: the pieces that make Bloom look like itself. The cycle ring, the dark "dusk" top of
 * Today with its one-sentence reading, the vitals row, the food rulers, and the page masthead.
 */

const longDate = (d: string) =>
  new Date(d + "T12:00:00").toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" }).replace(",", " ·");

/** A page heading: a small date line, then a serif title with an italic word. */
export function Mast({ kicker, title, em, children }: { kicker?: string; title: string; em?: string; children?: ReactNode }) {
  return (
    <header className="mast-page">
      <div className="cap">{kicker ?? longDate(localToday())}</div>
      <h1 className="display">{title}{em && <> <em>{em}</em></>}</h1>
      {children}
    </header>
  );
}

interface RingDays { day: number; len: number; period: number; win: [number, number] | null; ov: number | null }

/** Where the ring's marks go: today, the period, the likely window and ovulation, as days of the cycle. */
export function ringDays(info: Today, p: Prediction | null, avgLen: number): RingDays | null {
  const c = info.cycle;
  if (!c || !info.cycleDay) return null;
  const dayOf = (d: string) => diffDays(d, c.start) + 1;
  const end = p?.period?.start ?? info.nextPeriod ?? addDays(c.start, avgLen);
  const len = Math.min(45, Math.max(dayOf(end) - 1, info.cycleDay, 21));
  const winD = p ? { start: addDays(p.likely.start, -5), end: p.likely.end } : info.fertileStart && info.fertileEnd ? { start: info.fertileStart, end: info.fertileEnd } : null;
  const ovD = p?.ovulationDate ?? info.ovulation;
  return {
    day: info.cycleDay,
    len,
    period: Math.max(1, dayOf(c.periodEnd)),
    win: winD ? [dayOf(winD.start), dayOf(winD.end)] : null,
    ov: ovD ? dayOf(ovD) : null,
  };
}

/**
 * The cycle as a ring: each phase a fine arc (bright where she's been, faint ahead), the window and the
 * likely ovulation day on it, today a small light, and the phase names set along the curve.
 */
export function Orbit({ ring, size = 236, labels = true, children }: { ring: RingDays; size?: number; labels?: boolean; children?: ReactNode }) {
  const uid = useId().replace(/:/g, "");
  const c = size / 2;
  const r = size * 0.4;
  const w = Math.max(2.5, size / 52);
  const { len, day } = ring;
  // Day d (1-based) runs from position d-1 to d; position 0 is the top.
  const rad = (pos: number) => ((-90 + (pos * 360) / len) * Math.PI) / 180;
  const pt = (pos: number, rr: number) => [c + rr * Math.cos(rad(pos)), c + rr * Math.sin(rad(pos))] as const;
  const f = (n: number) => n.toFixed(2);
  const arc = (a: number, b: number, rr: number, sweep = 1) => {
    const [x0, y0] = pt(sweep ? a : b, rr);
    const [x1, y1] = pt(sweep ? b : a, rr);
    return `M${f(x0)} ${f(y0)} A${rr} ${rr} 0 ${Math.abs(b - a) / len > 0.5 ? 1 : 0} ${sweep} ${f(x1)} ${f(y1)}`;
  };
  // Shave each phase so round caps leave a clean gap between them.
  const shave = ((w / 2 + size / 90) / (2 * Math.PI * r)) * len;
  const win = ring.win ? [Math.max(ring.win[0], ring.period + 1), Math.min(ring.win[1], len)] as const : null;
  const phases: { key: string; from: number; to: number; label?: string }[] = [
    { key: "period", from: 1, to: ring.period, label: "Period" },
    ...(win
      ? [
          { key: "follicular", from: ring.period + 1, to: win[0] - 1 },
          { key: "fertile", from: win[0], to: win[1], label: "Fertile" },
          { key: "luteal", from: win[1] + 1, to: len, label: "Luteal" },
        ]
      : [{ key: "follicular", from: ring.period + 1, to: len }]),
  ].filter((p) => p.to >= p.from);
  const now = day - 0.5;
  const [tx, ty] = pt(Math.min(now, len - 0.5), r);
  const ov = ring.ov && ring.ov <= len ? pt(ring.ov - 0.5, r) : null;
  const lr = r + size * 0.085;

  return (
    <div className="orbit" style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} aria-hidden>
        <defs>
          <radialGradient id={`${uid}g`}><stop offset="0" stopColor="#fbf6fc" stopOpacity="0.55" /><stop offset="1" stopColor="#fbf6fc" stopOpacity="0" /></radialGradient>
        </defs>
        {Array.from({ length: len }, (_, i) => {
          const [x1, y1] = pt(i + 0.5, r - w * 2.1);
          const [x2, y2] = pt(i + 0.5, r - w * (i % 7 === 6 ? 3.6 : 2.9));
          return <line key={i} x1={f(x1)} y1={f(y1)} x2={f(x2)} y2={f(y2)} className={`tick${i + 1 < day ? " past" : ""}`} />;
        })}
        {phases.map((p) => {
          const a = p.from - 1 + shave, b = p.to - shave;
          if (b <= a) return null;
          const cut = Math.min(Math.max(now, a), b);
          return (
            <g key={p.key} className={`ph ${p.key}`} strokeWidth={w}>
              <path d={arc(a, b, r)} className="ahead" />
              {cut > a && <path d={arc(a, cut, r)} className="done" />}
            </g>
          );
        })}
        {ov && <circle cx={f(ov[0])} cy={f(ov[1])} r={w * 0.95} className="orbit-ov" />}
        <circle cx={f(tx)} cy={f(ty)} r={w * 4.2} fill={`url(#${uid}g)`} className="orbit-glow" />
        <circle cx={f(tx)} cy={f(ty)} r={w * 1.35} className="orbit-now" />
        {labels && phases.filter((p) => p.label).map((p) => {
          const mid = (p.from - 1 + p.to) / 2;
          const deg = -90 + (mid * 360) / len;
          const bottom = Math.sin((deg * Math.PI) / 180) > 0.2;
          const span = len / 5;
          const id = `${uid}${p.key}`;
          return (
            <g key={p.key}>
              <path id={id} d={arc(mid - span, mid + span, bottom ? lr + 3 : lr, bottom ? 0 : 1)} fill="none" />
              <text className={`orbit-label ${p.key}`} dominantBaseline="middle">
                <textPath href={`#${id}`} startOffset="50%" textAnchor="middle">{p.label!.toUpperCase()}</textPath>
              </text>
            </g>
          );
        })}
      </svg>
      <div className="orbit-core">{children}</div>
    </div>
  );
}

const PHASE_WORD: Record<string, string> = {
  menstrual: "menstrual, resting", follicular: "follicular, rising", fertile: "your window", ovulation: "ovulation",
  tww_early: "luteal, the wait", tww_mid: "luteal, the wait", tww_late: "luteal, nearly there", late: "period due", unknown: "",
};

/** The dark top of Today: date, her initial, the ring, and the day (with the prediction) in one sentence. */
export function Dusk({ partner = false }: { partner?: boolean }) {
  const { model, prediction, predictionHistory, predicting, wearable, settings, role } = useStore();
  const [open, setOpen] = useState(false);
  const today = localToday();
  const info = useMemo(() => phaseFor(today, model), [today, model]);
  const phase = displayPhase(info, prediction);
  const ring = ringDays(info, prediction, model.avgCycleLength);
  const names = namesOf(settings);
  const initial = ((role === "partner" ? names.partner : names.me) || "B").trim()[0].toUpperCase();
  const lastNight = wearable.find((w) => w.date === today) ?? null;
  const r = readingFor(phase, today, prediction, lastNight?.sleepScore, partner, names.me || "She");
  const who = names.me || "She";
  const ov = prediction ? ovulationWords(prediction) : null;
  // "Your fertile window is open; ovulation likely Dec 10 – 14." One sentence, not a second card.
  const middle = r.em || ov ? (
    <>
      {r.em && <em>{r.em}</em>}
      {r.em && ov ? "; " : ""}
      {ov && (r.em ? ov : ov[0].toUpperCase() + ov.slice(1))}.
    </>
  ) : null;

  return (
    <section className={`dusk${partner ? " dusk-partner" : ""}`}>
      <div className="dusk-mast">
        <span>{longDate(today)}</span>
        <a className="mono" href="#/settings" aria-label="You and settings">{initial}</a>
      </div>
      {partner ? (
        <div className="dusk-row">
          {ring && <Orbit ring={ring} size={118} labels={false}><b className="numeral sm">{ring.day}</b></Orbit>}
          <p className="reading">{who} is on day {info.cycleDay}{PHASE_WORD[phase] ? <>, {PHASE_WORD[phase]}</> : null}. {middle}</p>
        </div>
      ) : (
        <>
          {ring && (
            <Orbit ring={ring}>
              <small>Day</small>
              <b className="numeral">{ring.day}</b>
              <i>{ring.win && ring.day >= ring.win[0] && ring.day <= ring.win[1] && phase !== "ovulation" ? "fertile window" : PHASE_WORD[phase]}</i>
            </Orbit>
          )}
          <p className="reading">
            {r.lead} {middle}{r.tail && <> {r.tail}.</>}
          </p>
        </>
      )}
      {prediction && (
        <button className="dusk-meta" onClick={() => setOpen(!open)} aria-expanded={open}>
          <span className="conf" aria-hidden>{[1, 2, 3].map((i) => <i key={i} className={i <= CONFIDENCE_DOTS[prediction.confidence] ? "on" : ""} />)}</span>
          <span>{prediction.confidence} confidence · {predictionStatus(prediction, predictionHistory).toLowerCase()}{predicting ? " …" : ""}</span>
          {!partner && <span className="more">{open ? "less" : "why"}</span>}
        </button>
      )}
      {open && !partner && <CycleDetail />}
    </section>
  );
}

function Spark({ values, good }: { values: number[]; good?: boolean }) {
  if (values.length < 2) return null;
  const w = 84, h = 18;
  const mn = Math.min(...values), mx = Math.max(...values);
  const xy = values.map((v, i) => [2 + (i * (w - 4)) / (values.length - 1), h - 3 - ((v - mn) / (mx - mn || 1)) * (h - 6)]);
  const [lx, ly] = xy[xy.length - 1];
  return (
    <svg className="spark" width={w} height={h} aria-hidden>
      <path d={xy.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("")} />
      <circle cx={lx} cy={ly} r={2.2} className={good ? "good" : ""} />
    </svg>
  );
}

/** Last night from Oura: sleep, HRV and temperature against her own last two weeks. */
export function Vitals() {
  const { wearable, meals, weights, targets, role, settings } = useStore();
  const today = localToday();
  const pregnant = !!activePregnancy(settings);
  // Food and weight are hers alone; in pregnancy, gain has its own guide.
  const balance = useMemo(
    () => (role === "partner" || pregnant ? null : energyBalance({ intake: intakeByDay(meals), burnKcal: targets?.today?.burnEstimate ?? null, weights, today })),
    [role, pregnant, meals, targets, weights, today],
  );
  const recent = wearable.filter((w) => w.date > addDays(today, -15) && w.date <= today).sort((a, b) => a.date.localeCompare(b.date));
  if (!recent.length && !balance) return null;
  const last: Partial<(typeof recent)[number]> = recent[recent.length - 1] ?? {};
  const col = (key: "sleepScore" | "hrv" | "tempDev") => recent.map((w) => w[key]).filter((v): v is number => typeof v === "number");
  const norm = (xs: number[]) => (xs.length > 1 ? xs.slice(0, -1).reduce((a, b) => a + b, 0) / (xs.length - 1) : null);
  const cells: { label: string; value: string; sub: string; series: number[]; good: boolean }[] = [];
  const sleep = col("sleepScore");
  if (last.sleepScore != null) {
    const n = norm(sleep);
    const d = n == null ? 0 : Math.round(last.sleepScore - n);
    cells.push({ label: "Sleep", value: String(last.sleepScore), sub: n == null || Math.abs(d) < 2 ? "about your norm" : `${d > 0 ? "+" : "−"}${Math.abs(d)} on your norm`, series: sleep.slice(-7), good: d >= 2 });
  }
  const hrv = col("hrv");
  if (last.hrv != null) {
    const n = norm(hrv);
    const d = n == null ? 0 : Math.round(last.hrv - n);
    cells.push({ label: "HRV", value: String(Math.round(last.hrv)), sub: n == null || Math.abs(d) < 2 ? "steady" : `${d > 0 ? "+" : "−"}${Math.abs(d)} ms`, series: hrv.slice(-7), good: d >= 2 });
  }
  if (last.tempDev != null) {
    const t = last.tempDev;
    cells.push({ label: "Temp", value: tempDeltaF(t), sub: t >= 0.25 ? "running warm" : t <= -0.15 ? "running cool" : "near your baseline", series: col("tempDev").slice(-7), good: false });
  }
  const balanceSeries = !balance ? [] : balance.source === "food"
    ? balance.series
    : trendSeries(weights, addDays(today, -13), today).map((t) => t.avg).filter((v): v is number => v != null);
  if (!cells.length && !balance) return null;
  return (
    <>
    {cells.length > 0 && <div className="vitals" aria-label={last.date === today ? "Last night" : "Latest night"}>
      {cells.map((c) => (
        <div key={c.label}>
          <div className="cap">{c.label}</div>
          <b>{c.value}</b>
          <span className={c.good ? "good" : ""}>{c.sub}</span>
          <Spark values={c.series} good={c.good} />
        </div>
      ))}
    </div>}
    {balance && (
      <a className="balance" href="#/insights" aria-label={`Energy balance: ${balance.word}, ${balance.sub}`}>
        <span className="cap">Balance</span>
        <b>{balance.word}</b>
        <span className="sub">{balance.sub}</span>
        {balanceSeries.length > 1 && <Spark values={balanceSeries} good={false} />}
      </a>
    )}
    </>
  );
}

/** One fine ruler: what's done against today's target, and how far to go, plainly. */
function Ruler({ label, value, of, unit, tone, done = "there", over }: {
  label: string; value: number; of: number; unit: string; tone?: "forest" | "moss" | "ice"; done?: string; over?: number;
}) {
  const pct = Math.max(0, Math.min(100, (value / of) * 100));
  const n = (v: number) => Math.round(v).toLocaleString();
  const left = of - value;
  // Energy has a range: past the target but under its top is still "in range", never "over".
  const status = left > 0.5 ? `${n(left)} ${unit === "active kcal" ? "kcal" : unit} to go` : over != null && value > over ? `${n(value - over)} past the range` : done;
  return (
    <div className="ruler">
      <div className="ruler-lab">
        <span>{label}<i>{status}</i></span>
        <span><b>{n(value)}</b> / {n(of)}{unit === "kcal" || unit === "g" ? ` ${unit}` : ""}</span>
      </div>
      <div className="ruler-track"><div className={`ruler-fill${tone ? ` ${tone}` : ""}`} style={{ width: `${pct}%` }} /></div>
    </div>
  );
}

/** Today's measure: energy, protein, fiber and movement against today's targets, then how the need is built. */
export function Measure() {
  const { goals, meals, targets, goalInfo, wearable, settings } = useStore();
  if (!goals) return null;
  const today = localToday();
  const t = targets?.today?.inputs ?? null;
  const eaten = totals(dayItems(meals, today));
  const at = targets?.today?.changedAt ? new Date(targets.today.changedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : null;
  if (!t) return null;
  const proteinLeft = Math.max(0, Math.round(t.proteinG - eaten.proteinG));
  const kcalLeft = t.rangeLow - eaten.kcal;
  const line = eaten.kcal === 0 ? "Nothing logged yet. Tap the seal and tell me what you've had."
    : kcalLeft > 450 ? `Room for a proper meal${proteinLeft >= 20 ? `; aim for ${Math.min(50, proteinLeft)} g of protein` : ""}.`
    : eaten.kcal <= t.rangeHigh ? (proteinLeft >= 15 ? `Nearly there. ${proteinLeft} g more protein lands it.` : "You're in your range today.")
    : "Past the range today. That's fine; the week is what counts.";
  // Move: Oura's active calories against the move goal she set in Oura (today's, else the latest one).
  const todayW = wearable.find((w) => w.date === today);
  const moveGoal = todayW?.activeTargetKcal ?? [...wearable].sort((x, y) => y.date.localeCompare(x.date)).find((w) => w.activeTargetKcal)?.activeTargetKcal ?? null;
  return (
    <section className="measure">
      <div className="sechead">
        <h3>Today's <em>measure</em></h3>
        <a className="cap" href={`#/food/${today}`}>{goalInfo ? `${goalInfo.headline} · ` : ""}{at ? `live ${at}` : "details"}</a>
      </div>
      <Ruler label="Energy" value={eaten.kcal} of={t.kcal} unit="kcal" done={eaten.kcal <= t.rangeHigh ? "in your range" : "there"} over={t.rangeHigh} />
      <Ruler label="Protein" value={eaten.proteinG} of={t.proteinG} unit="g" tone="forest" />
      <Ruler label="Fiber" value={eaten.fiberG} of={fiberTargetG(!!activePregnancy(settings))} unit="g" tone="moss" />
      {moveGoal ? (
        <Ruler label="Move" value={todayW?.activeKcal ?? 0} of={moveGoal} unit="active kcal" tone="ice" done="Oura goal met" />
      ) : null}
      <p className="note">{line}</p>
      <Energy t={t} />
      {t.gain ? <p className="tiny muted">{t.gain.line}</p> : goalInfo?.line && <a className="tiny muted" href="#/settings/goals" style={{ display: "block", marginTop: 6, textDecoration: "none" }}>{goalInfo.line}</a>}
    </section>
  );
}

/**
 * Pregnancy's dusk: forty weeks as a ring (longer marks where the trimesters turn), this week a small
 * light, the week in the middle and the day's line underneath. Tapping the ring opens the week.
 */
export function PregDusk({ g, preg, week, partner = false }: { g: Gestation; preg: Pregnancy; week: WeekContent; partner?: boolean }) {
  const { settings, role } = useStore();
  const names = namesOf(settings);
  const initial = ((role === "partner" ? names.partner : names.me) || "B").trim()[0].toUpperCase();
  const today = localToday();
  // A thin 40-week arc around the picture: where she is, and the two trimester turns.
  const size = 248, c = size / 2, r = size / 2 - 10;
  const ang = (w: number) => ((-90 + (w * 360) / 40) * Math.PI) / 180;
  const pt = (w: number, rr = r) => [c + rr * Math.cos(ang(w)), c + rr * Math.sin(ang(w))] as const;
  const at = Math.max(0.4, Math.min(40, g.totalDays / 7));
  const [tx, ty] = pt(at);
  const [ax, ay] = pt(0);
  const days = Math.max(28, g.totalDays);
  const fruit = week.size.fruit;
  const due = new Date(preg.dueDate + "T12:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const next = nextUp(preg, today);
  return (
    <section className="dusk preg-dusk">
      <div className="dusk-mast">
        <span>{longDate(today)}</span>
        <a className="mono" href="#/settings" aria-label="You and settings">{initial}</a>
      </div>
      <a className="preg-orbit" href={`#/week/${g.weeks}`} aria-label={`Week ${g.weeks}: open the week`} style={{ width: size, height: size }}>
        <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} aria-hidden>
          <defs><radialGradient id="pglow"><stop offset="0" stopColor="#fbf6fc" stopOpacity="0.45" /><stop offset="1" stopColor="#fbf6fc" stopOpacity="0" /></radialGradient></defs>
          <circle cx={c} cy={c} r={r} className="po-track" />
          <path d={`M${ax.toFixed(1)} ${ay.toFixed(1)} A${r} ${r} 0 ${at > 20 ? 1 : 0} 1 ${tx.toFixed(1)} ${ty.toFixed(1)}`} className="po-done" />
          {[13, 27].map((w) => { const [x1, y1] = pt(w, r - 5); const [x2, y2] = pt(w, r + 5); return <line key={w} x1={x1} y1={y1} x2={x2} y2={y2} className="po-turn" />; })}
          <circle cx={tx} cy={ty} r={14} className="orbit-glow" fill="url(#pglow)" />
          <circle cx={tx} cy={ty} r={4.5} className="orbit-now" />
        </svg>
        <span className="po-pair">
          <span className="po-bubble baby"><svg viewBox="0 0 100 100"><BabyArt days={days} /></svg></span>
          <span className="po-eq">≈</span>
          <span className="po-bubble"><SizeArt theme="fruit" art={fruit.art} size={92} title={fruit.name} /></span>
        </span>
      </a>
      <div className="preg-ga">
        <h1>{partner && <span className="po-who">{names.me || "She"} is </span>}{g.weeks} {g.weeks === 1 ? "week" : "weeks"}{g.days > 0 && <small> + {g.days} {g.days === 1 ? "day" : "days"}</small>}</h1>
        <p>About the size of <em>{fruit.name}</em></p>
        {next && <NextPill next={next} />}
        {partner
          ? <div className="po-due">Due {due} · Trimester {["", "I", "II", "III"][g.trimester]}</div>
          : <a className="po-due" href="#/settings/pregnancy" aria-label={`Due ${due}. Change how it's set`}>Due {due} · Trimester {["", "I", "II", "III"][g.trimester]} <span aria-hidden>✎</span></a>}
      </div>
    </section>
  );
}

const shortDay = (d: string) => new Date(d + "T12:00:00").toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });

/** The hero's one line: days to the next thing, or the booked date once it's booked. Taps through to what's coming. */
function NextPill({ next }: { next: NextUp }) {
  const n = next;
  const body = n.state === "today" ? <><b>Today</b> {n.title}{n.time ? ` at ${clock(n.time)}` : ""}</>
    : n.state === "now" ? <>{n.title} window is open · <b>book it</b></>
    : n.state === "booked" ? <><b>{n.days}</b> {n.days === 1 ? "day" : "days"} to your {lower(n.title)} · {shortDay(n.date)}{n.time ? `, ${clock(n.time)}` : ""}</>
    : n.state === "window" ? <><b>{n.days}</b> {n.days === 1 ? "day" : "days"} to your {lower(n.title).replace("first visit", "first-visit")} window</>
    : <><b>{n.days}</b> {n.days === 1 ? "day" : "days"} to {n.id === "halfway" ? "halfway" : `your ${lower(n.title)}`}</>;
  return <a className="next-pill" href="#/weeks">{body}<span aria-hidden> ›</span></a>;
}
const lower = (t: string) => (/^[A-Z]{2,}/.test(t) ? t : t[0].toLowerCase() + t.slice(1));
