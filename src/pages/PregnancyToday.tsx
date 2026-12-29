import { PregDusk } from "../components/Almanac";
import { localToday, prettyDate } from "../../shared/dates";
import { gaLabel, type PregFlag } from "../../shared/pregnancy";
import { offsetPhrase } from "../../shared/scans";
import type { Pregnancy } from "../../shared/types";
import { LatestScanCard } from "../components/Scans";
import { LittleThings } from "../components/LittleThings";
import { DailyRead, EnergyCard, MoveCard, NourishCard } from "../components/PregCards";
import { QuickCheckIn } from "../components/QuickCheckIn";
import { CallsCard } from "../components/Care";
import { TodaysQuestion } from "../components/TodaysQuestion";
import { DuelCard } from "../components/DuelCard";
import { useEffect } from "react";
import { useStore } from "../lib/store";
import { useViewer } from "../lib/viewer";
import { newId, usePregnancy, useSavePregnancy, type Timeline } from "../lib/pregnancy";

/**
 * Today is for the daily check-in: a short baby line at the top, then check-in (mood, symptoms,
 * prenatal, habits), energy, Nourish and Move, any calls to make, today's read, and one thing to do.
 * Energy, Nourish, Move and habits are hers alone (the partner has PartnerToday).
 */
export function PregnancyToday() {
  const p = usePregnancy()!;
  const { preg, g, week, flags, today, timeline } = p;
  const { syncOura, oura } = useStore();
  // Pull last night from Oura when the app opens (the store skips it if it synced in the last 20 minutes).
  useEffect(() => {
    syncOura().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [oura?.connected]);

  return (
    <div className="almanac-today preg">
      <PregDusk g={g} preg={preg} week={week} />
      <div className="paper stack">
        {flags.length > 0 && <Alerts flags={flags} preg={preg} />}
        <TimelineSwitch timeline={timeline} canSwitch />
        <QuickCheckIn today={today} preg={preg} />
        <EnergyCard today={today} />
        <NourishCard today={today} />
        <MoveCard today={today} preg={preg} weeks={g.weeks} />
        <CallsCard preg={preg} today={today} compact />
        <DailyRead g={g} preg={preg} week={week} />
        <LittleThings key={today} g={g} preg={preg} week={week} today={today} />
        <LatestScanCard preg={preg} today={today} />
        <TodaysQuestion g={timeline.dates} preg={preg} today={today} />
        <DuelCard />
        <p className="tiny muted center">General information, not medical advice.</p>
      </div>
    </div>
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

const LEVEL_LABEL = { urgent: "Call now", call: "Call your doctor today", mention: "Keep an eye on it" };

export function Alerts({ flags, preg }: { flags: PregFlag[]; preg: Pregnancy }) {
  const save = useSavePregnancy();
  const mine = useViewer() !== "partner";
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
          {f.level !== "urgent" && mine && (
            <button className="btn ghost small alert-ask" onClick={() => save({ handled: { ...preg.handled, [f.id]: f.date } })}>
              My doctor knows
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
