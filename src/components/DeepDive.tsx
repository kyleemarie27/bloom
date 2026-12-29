import { useEffect, useMemo, useState } from "react";
import { addDays, localToday } from "../../shared/dates";
import { gaLabel, gaLong, knownToDoctor, type Gestation } from "../../shared/pregnancy";
import { personalGestation, scansForAi, timelineForAi } from "../../shared/scans";
import type { Pregnancy } from "../../shared/types";
import { weekContent, type WeekContent } from "../content/pregnancy";
import { dataNotes, READ_FORMATS, type DailyRead as Dive } from "../../shared/dailyRead";
import { api } from "../lib/api";
import { newId, usePregnancy, useSavePregnancy } from "../lib/pregnancy";
import { useStore } from "../lib/store";
import { Prose } from "./WeekGuide";

/**
 * Today's read: one short new thing, written once a day by AI and cached on the server (api/deep-dive.ts).
 * It follows the body timeline when a scan gives one, whichever view is shown.
 */
type Src = Pick<ReturnType<typeof useStore>, "byDate" | "meals" | "wearable" | "workouts" | "labs" | "role">;

/** The read's key and context for a date: one read per gestational day. */
function diveFor(date: string, preg: Pregnancy, src: Src) {
  const g = personalGestation(date, preg);
  const week = weekContent(g.weeks);
  const known = knownToDoctor([...src.byDate.values()], preg, date);
  const key = `read1-${gaLabel(g).replace(" ", "")}${known.length ? `-k${known.map((k) => k.replace(/\W/g, "")).join("-")}` : ""}`;
  const context = {
    pregnant: true,
    today: date,
    gestationalAge: gaLong(g),
    trimester: g.trimester,
    dueDate: preg.dueDate,
    names: { pregnant: preg.momName ?? null, partner: preg.partnerName ?? null },
    scans: scansForAi(preg),
    timelines: timelineForAi(date, preg),
    // She can already read all of this in the week guide, so it isn't news.
    alreadyInTheApp: [week.headline, week.days[Math.max(0, Math.min(6, g.days))], ...week.baby.map((b) => b.t)],
    upcomingAppointments: preg.appointments.filter((a) => a.date >= date).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 2).map((a) => ({ date: a.date, title: a.title })),
    recentLabs: src.labs.filter((l) => l.date >= addDays(date, -60)).slice(-12).map((l) => ({ date: l.date, test: l.test })),
    doctorAlreadyKnows: known,
    recentLogs: [0, 1, 2, 3, 4, 5, 6].map((n) => addDays(date, -n)).map((d) => {
      const l = src.byDate.get(d);
      return l ? { date: d, symptoms: l.symptoms, mood: l.mood, ...l.preg } : null;
    }).filter(Boolean),
    // Hers alone; the server drops it for the partner as well.
    ...(src.role === "partner" ? {} : { body: { dataNotes: dataNotes({ today: date, meals: src.meals, nights: src.wearable, workouts: src.workouts }) } }),
  };
  return { key, context };
}

/**
 * Once today's read is in, write tomorrow's in the background (once a day per phone), so the
 * morning open finds it ready instead of waiting on AI. It's the same request tomorrow's Today
 * makes, so the server's cache answers it.
 */
function prewriteTomorrow(today: string, preg: Pregnancy, src: Src) {
  const flag = "bloom-prewrote";
  try {
    if (localStorage.getItem(flag) === today) return;
    localStorage.setItem(flag, today);
  } catch { /* private mode: just try */ }
  const tomorrow = addDays(today, 1);
  const { key, context } = diveFor(tomorrow, preg, src);
  setTimeout(() => api.deepDive(tomorrow, key, context, false).catch(() => {}), 4000);
}

/** Reads already fetched this session, so the reader opens on the text the Today card just loaded. */
const cache = new Map<string, Dive>();

export function useDeepDive(_g: Gestation, preg: Pregnancy, _week: WeekContent) {
  const src = useStore();
  const date = localToday();
  const { key, context } = useMemo(() => diveFor(date, preg, src),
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
        if (!d.body) setErr("Today's read came out incomplete.");
        else {
          cache.set(date + key, d);
          setDive(d);
          prewriteTomorrow(date, preg, src);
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

/** Today's read in full: about 100 words, with more behind Go deeper. */
export function DeepDive({ g, preg, week }: { g: Gestation; preg: Pregnancy; week: WeekContent }) {
  const save = useSavePregnancy();
  const { dive, err, retry } = useDeepDive(g, preg, week);
  const [added, setAdded] = useState<string[]>([]);
  const [more, setMore] = useState(false);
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
        <i style={{ width: "70%" }} /><i /><i /><i style={{ width: "60%" }} />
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
        <div className="read-kind">{READ_FORMATS[dive.format].label}</div>
        <h3 className="dive-title">{dive.title}</h3>
      </div>
      <Prose text={dive.body} />
      {dive.experiment && <p className="dive-next">Try it: {dive.experiment}. Bloom will check back in 3 days.</p>}
      {dive.deeper && (more
        ? <div className="dive-more"><Prose text={dive.deeper} /></div>
        : <button className="btn small" style={{ alignSelf: "flex-start" }} onClick={() => setMore(true)}>Go deeper</button>)}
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
