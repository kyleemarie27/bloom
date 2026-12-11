import { useState } from "react";
import { PregDusk } from "../components/Almanac";
import { localToday, prettyDate } from "../../shared/dates";
import { gaLabel, gaLong, type Gestation, type PregFlag } from "../../shared/pregnancy";
import { offsetPhrase } from "../../shared/scans";
import type { Pregnancy } from "../../shared/types";
import { nextMilestone, TRIMESTERS, type WeekContent } from "../content/pregnancy";
import { BabySize } from "../components/BabySize";
import { LatestScanCard } from "../components/Scans";
import { LittleThings } from "../components/LittleThings";
import { useDeepDive } from "../components/DeepDive";
import { QuickCheckIn } from "../components/QuickCheckIn";
import { TodaysQuestion } from "../components/TodaysQuestion";
import { DuelCard } from "../components/DuelCard";
import { newId, usePregnancy, useSavePregnancy, type Timeline } from "../lib/pregnancy";
import { useStore } from "../lib/store";
import { useTodayPlan } from "../lib/todayPlan";

/**
 * Today, in the order a day goes: see the baby, read what today means, check in, do the little
 * things, then a question and the duel to end on. Each piece lives here once; the deeper layers sit
 * in Weeks. No food rulers or Oura numbers here: in pregnancy they don't change what she does today
 * (food stays in Log, the nights stay in Notes).
 */
export function PregnancyToday() {
  const p = usePregnancy()!;
  const { aiEnabled } = useStore();
  const { preg, g, week, flags, today, timeline } = p;

  return (
    <div className="almanac-today preg">
      <PregDusk g={g} preg={preg} week={week} />
      <div className="paper stack">
        {flags.length > 0 && <Alerts flags={flags} preg={preg} />}
        <TimelineSwitch timeline={timeline} canSwitch />
        <TodayCard g={g} preg={preg} week={week} ai={aiEnabled} />
        <LatestScanCard preg={preg} today={today} />
        <QuickCheckIn today={today} preg={preg} />
        <LittleThings key={today} g={g} preg={preg} week={week} today={today} />
        <TodaysQuestion g={timeline.dates} preg={preg} today={today} />
        <DuelCard />
        <p className="tiny muted center">Bloom gives general information, not medical advice. Your doctor or midwife knows your situation best.</p>
      </div>
    </div>
  );
}

/** The hero on both partners' Today: baby next to a fruit, how far along, and the next thing to look forward to. */
export function PregnancyHero({ g, preg, timeline, canSwitch = false }: { g: Gestation; preg: Pregnancy; timeline: Timeline; canSwitch?: boolean }) {
  return (
    <BabySize
      g={g}
      href={`#/week/${g.weeks}`}
      className={`hero-size tri-${g.trimester}`}
      header={
        <div className="stack" style={{ gap: 2 }}>
          <div className="muted small">{prettyDate(localToday(), true)}</div>
          <h1>{gaLong(g)}</h1>
          <TimelineSwitch timeline={timeline} canSwitch={canSwitch} />
        </div>
      }
      footer={<Progress g={g} preg={preg} daysToGo={timeline.dates.daysToGo} />}
    />
  );
}

/**
 * Two timelines, side by side: the medical one (always shown) and where your body measured on
 * your scans. The toggle picks which one Today's day-by-day follows; it's saved for both devices.
 */
function TimelineSwitch({ timeline, canSwitch }: { timeline: Timeline; canSwitch: boolean }) {
  const save = useSavePregnancy();
  const { body, dates, view } = timeline;
  if (!body) return null;
  const scan = `your ${prettyDate(body.scan.date)} scan`;
  const line = body.offset === 0
    ? `${scan[0].toUpperCase()}${scan.slice(1)} matches your dates, so both timelines are the same.`
    : view === "body"
      ? <>By your dates: <b>{gaLabel(dates)}</b>, what your doctor goes by. Day by day follows {scan}, {offsetPhrase(body.offset)}.</>
      : <>By your body: <b>{gaLabel(body.g)}</b>. {scan[0].toUpperCase()}{scan.slice(1)} measured {offsetPhrase(body.offset)}.</>;
  return (
    <div className="stack timeline-switch" style={{ gap: 6 }}>
      {canSwitch && body.offset !== 0 && (
        <div className="tabs timeline-tabs" role="tablist" aria-label="Which timeline to follow">
          <button role="tab" aria-selected={view === "dates"} onClick={() => save({ timeline: "dates" })}>By my dates</button>
          <button role="tab" aria-selected={view === "body"} onClick={() => save({ timeline: "body" })}>By my body</button>
        </div>
      )}
      <p className="tiny muted timeline-line">{line}</p>
    </div>
  );
}

/** A thin trimester progress bar with the due date, days to go and the next milestone. */
function Progress({ g, preg, daysToGo }: { g: Gestation; preg: Pregnancy; daysToGo: number }) {
  const tri = TRIMESTERS[g.trimester];
  const next = nextMilestone(g.totalDays);
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="preg-bar" role="img" aria-label={`${Math.round(g.pct * 100)}% of the way to your due date`}>
        <span style={{ width: `${Math.max(2, g.pct * 100)}%` }} />
        <i style={{ left: `${(13 / 40) * 100}%` }} />
        <i style={{ left: `${(27 / 40) * 100}%` }} />
      </div>
      <div className="row between small muted">
        <span>{tri.name}</span>
        <span>Due {prettyDate(preg.dueDate)} · {daysToGo} days to go</span>
      </div>
      <DatingNote preg={preg} />
      {next && (
        <p className="milestone-line">
          <b>In {next.inDays} {next.inDays === 1 ? "day" : "days"}:</b> {next.t} <span aria-hidden>{next.icon}</span>
        </p>
      )}
    </div>
  );
}

/** Where the due date comes from, so it's clear what the weeks and baby's size are based on. */
function DatingNote({ preg }: { preg: Pregnancy }) {
  const scan = preg.dueDateSource === "scan" ? (preg.scans ?? []).find((s) => s.id === preg.datedBy) : null;
  const text = scan ? `Dated by your ${prettyDate(scan.date)} ultrasound`
    : preg.dueDateSource === "doctor" ? "Due date from your doctor"
    : preg.dueDateSource === "ovulation" ? "Dated from your confirmed ovulation"
    : "Dated from your last period until a scan confirms it";
  return <p className="tiny muted dating-note">{text}</p>;
}

/** Today's line, the personal note and today's read: everything to know about today, in one card. */
function TodayCard({ g, preg, week, ai }: { g: Gestation; preg: Pregnancy; week: WeekContent; ai: boolean }) {
  // The day's line already sits under the ring; this card carries the personal note and the read.
  return (
    <section className="card stack today-card">
      <div className="sechead"><h3>For you <em>today</em></h3><a className="cap" href={`#/week/${g.weeks}`}>week {g.weeks}</a></div>
      {ai && <PregLine g={g} preg={preg} week={week} />}
      {ai && <ReadTeaser g={g} preg={preg} week={week} href={`#/week/${g.weeks}/read`} />}
    </section>
  );
}

function ReadTeaser({ g, preg, week, href }: { g: Gestation; preg: Pregnancy; week: WeekContent; href: string }) {
  const { dive, err } = useDeepDive(g, preg, week);
  if (err) return null;
  return (
    <a className="read-teaser" href={href}>
      <span className="tiny muted">Today's read{dive ? ` · ${dive.minutes || 4} min` : ""}</span>
      <b>{dive ? dive.title : <span className="row muted small"><span className="spin" /> Writing today's read…</span>}</b>
    </a>
  );
}

const LEVEL_LABEL = { urgent: "Call now", call: "Call your doctor today", mention: "Keep an eye on it" };

export function Alerts({ flags, preg }: { flags: PregFlag[]; preg: Pregnancy }) {
  const save = useSavePregnancy();
  const asked = (f: PregFlag) => preg.questions.some((q) => q.text.startsWith(f.title));
  const ask = (f: PregFlag) =>
    save({ questions: [...preg.questions, { id: newId(), text: `${f.title} (logged ${prettyDate(f.date)})`, created: localToday(), done: null }] });
  return (
    <div className="stack" style={{ gap: 8 }} role="alert">
      {flags.map((f) => (
        <div key={f.id} className={`alert ${f.level}`}>
          <div className="alert-level">{LEVEL_LABEL[f.level]} · logged {prettyDate(f.date)}</div>
          <b>{f.title}</b>
          <p className="small">{f.detail}</p>
          {f.level !== "urgent" && (
            <button className="btn ghost small alert-ask" onClick={() => ask(f)} disabled={asked(f)}>
              {asked(f) ? "On the questions list ✓" : "+ Add to the questions for the doctor"}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

/** The AI's personal line for today, written once per gestational day along with today's plan. */
function PregLine({ g, preg, week }: { g: Gestation; preg: Pregnancy; week: WeekContent }) {
  const { line, err } = useTodayPlan(localToday(), { g, preg, week });
  const [more, setMore] = useState(false);
  if (err) return <p className="small muted">Couldn't write today's note: {err}</p>;
  if (!line) return <p className="muted row small"><span className="spin" /> Writing your note…</p>;
  return (
    <button className={`for-you-note${more ? " open" : ""}`} onClick={() => setMore(!more)} aria-expanded={more}>
      <span className="note-text">{line}</span>
      {!more && line.length > 150 && <span className="why-hint">more</span>}
    </button>
  );
}
