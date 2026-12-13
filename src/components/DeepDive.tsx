import { useEffect, useMemo, useState } from "react";
import { addDays, localToday } from "../../shared/dates";
import { gaLabel, gaLong, type Gestation } from "../../shared/pregnancy";
import { personalGestation, scansForAi, timelineForAi } from "../../shared/scans";
import type { Pregnancy } from "../../shared/types";
import { weekContent, type WeekContent } from "../content/pregnancy";
import { api, type DeepDive as Dive } from "../lib/api";
import { newId, usePregnancy, useSavePregnancy } from "../lib/pregnancy";
import { useStore } from "../lib/store";
import { Prose } from "./WeekGuide";

/**
 * Today's deep dive for this gestational day: written once a day by AI, cached on the server.
 * Like the daily note, it follows the body timeline when a scan gives one, whichever view is shown.
 */
type ByDate = Map<string, { symptoms?: string[] | null; mood?: string | null; preg?: object | null }>;

/** The read's key and context for a date: one read per gestational day. */
function diveFor(date: string, preg: Pregnancy, byDate: ByDate) {
  const g = personalGestation(date, preg);
  const week = weekContent(g.weeks);
  const key = `dive2-${gaLabel(g).replace(" ", "")}`;
  const context = {
    pregnant: true,
    today: date,
    gestationalAge: gaLong(g),
    trimester: g.trimester,
    dayOfWeek: g.days,
    dueDate: preg.dueDate,
    scans: scansForAi(preg),
    timelines: timelineForAi(date, preg),
    thisWeekSummary: week.headline,
    babyThisWeek: week.baby.map((b) => b.t),
    todaysLine: week.days[Math.max(0, Math.min(6, g.days))],
    recentLogs: [0, 1, 2, 3, 4, 5, 6].map((n) => addDays(date, -n)).map((d) => {
      const l = byDate.get(d);
      return l ? { date: d, symptoms: l.symptoms, mood: l.mood, ...l.preg } : null;
    }).filter(Boolean),
  };
  return { key, context };
}

/**
 * Once today's read is in, write tomorrow's in the background (once a day per phone), so the
 * morning open finds it ready instead of waiting on AI. It's the same request tomorrow's Today
 * makes, so the server's cache answers it.
 */
function prewriteTomorrow(today: string, preg: Pregnancy, byDate: ByDate) {
  const flag = "bloom-prewrote";
  try {
    if (localStorage.getItem(flag) === today) return;
    localStorage.setItem(flag, today);
  } catch { /* private mode: just try */ }
  const tomorrow = addDays(today, 1);
  const { key, context } = diveFor(tomorrow, preg, byDate);
  setTimeout(() => api.deepDive(tomorrow, key, context, false).catch(() => {}), 4000);
}

/** Reads already fetched this session, so the reader opens on the text the Today card just loaded. */
const cache = new Map<string, Dive>();

export function useDeepDive(_g: Gestation, preg: Pregnancy, _week: WeekContent) {
  const { byDate } = useStore();
  const date = localToday();
  const { key, context } = useMemo(() => diveFor(date, preg, byDate),
    // Written once per gestational day: later logs don't rewrite it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [date, gaLabel(personalGestation(date, preg))]);
  const [dive, setDive] = useState<Dive | null>(() => cache.get(date + key) ?? null);
  const [err, setErr] = useState("");

  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setErr("");
    if (attempt === 0 && cache.has(date + key)) return;
    api.deepDive(date, key, context, attempt > 0)
      .then((d) => {
        if (!live) return;
        // Belt and braces: never show a read that's missing its body.
        if (!d.sections?.length) setErr("Today's read came out incomplete.");
        else {
          cache.set(date + key, d);
          setDive(d);
          prewriteTomorrow(date, preg, byDate);
        }
      })
      .catch((e) => live && setErr((e as Error).message));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, key, context, attempt]);
  return { dive, err, retry: () => { cache.delete(date + key); setDive(null); setAttempt((n) => n + 1); } };
}

/** Today's in-depth article: written once a day by AI for this exact gestational day. */
export function DeepDive({ g, preg, week }: { g: Gestation; preg: Pregnancy; week: WeekContent }) {
  const save = useSavePregnancy();
  const { dive, err, retry } = useDeepDive(g, preg, week);
  const [added, setAdded] = useState<string[]>([]);
  const date = localToday();

  if (err) {
    return (
      <div className="stack" style={{ gap: 8 }}>
        <p className="small muted">Couldn't write today's read: {err}</p>
        <button className="btn small" style={{ alignSelf: "flex-start" }} onClick={retry}>Try again</button>
      </div>
    );
  }
  if (!dive) {
    // Holds the article's shape while it's written, so nothing jumps when it lands.
    return (
      <div className="dive-skel" aria-busy="true">
        <p className="muted small row"><span className="spin" /> Writing today's read…</p>
        <i style={{ width: "70%" }} /><i /><i /><i style={{ width: "85%" }} /><i /><i style={{ width: "60%" }} />
      </div>
    );
  }

  const ask = (t: string) => {
    save({ questions: [...preg.questions, { id: newId(), text: t, created: date, done: null }] });
    setAdded([...added, t]);
  };
  return (
    <article className="deep-dive stack dive-in">
      <div>
        <div className="tiny muted">Today's deep dive · grab a tea, about {dive.minutes || 4} min</div>
        <h3 className="dive-title">{dive.title}</h3>
      </div>
      {dive.opener && <p className="dive-opener">{dive.opener}</p>}
      {dive.sections.map((s) => (
        <section key={s.heading}>
          <h4>{s.heading}</h4>
          <Prose text={s.body} />
        </section>
      ))}
      {dive.takeaways.length > 0 && (
        <div className="takeaways">
          <div className="tip-label">If you only remember this</div>
          <ul className="tips">{dive.takeaways.map((t) => <li key={t}>{t}</li>)}</ul>
        </div>
      )}
      {dive.signoff && <p className="dive-signoff">{dive.signoff}</p>}
      {dive.tomorrow && <p className="dive-next">🔮 {dive.tomorrow}</p>}
      <button className="btn ghost small" style={{ alignSelf: "flex-start" }} disabled={added.includes(dive.title)} onClick={() => ask(`About today's read, "${dive.title}": `)}>
        {added.includes(dive.title) ? "Added to your questions ✓" : "+ Add a question about this for my doctor"}
      </button>
    </article>
  );
}

/** #/read: today's read on its own page, opened from the Today card with the text already loaded. */
export function TodayRead() {
  const p = usePregnancy();
  useEffect(() => { window.scrollTo(0, 0); }, []);
  if (!p) return <a className="btn" href="#/today">Back to today</a>;
  const { g, preg } = p;
  const week = weekContent(g.weeks);
  return (
    <div className="stack read-page">
      <a className="back-link small" href="#/today">‹ Today</a>
      <div className="card"><DeepDive g={g} preg={preg} week={week} /></div>
      <a className="btn ghost" href={`#/week/${g.weeks}`}>Week {g.weeks} guide ›</a>
    </div>
  );
}
