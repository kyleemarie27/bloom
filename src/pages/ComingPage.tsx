import { useEffect, useRef, useState } from "react";
import { addDays, localToday } from "../../shared/dates";
import { clockLabel as clock, whatsComing, type ComingItem } from "../../shared/nextup";
import type { Appointment, Pregnancy } from "../../shared/types";
import { namesOf } from "../../shared/types";
import { AskChip } from "../components/PregCards";
import { newId, usePregnancy, useSavePregnancy } from "../lib/pregnancy";
import { useStore } from "../lib/store";
import { useViewer } from "../lib/viewer";

const fmt = (d: string, o: Intl.DateTimeFormatOptions) => new Date(d + "T12:00:00").toLocaleDateString(undefined, o);
const day = (d: string) => fmt(d, { month: "short", day: "numeric" });
const wday = (d: string) => fmt(d, { weekday: "short", month: "short", day: "numeric" });
const inDays = (n: number) => (n === 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days`);
const weeks = (i: ComingItem) => (i.weekFrom === i.weekTo ? `Wk ${i.weekFrom}` : `Wk ${i.weekFrom}–${i.weekTo}`);

/**
 * #/weeks: what's coming in the pregnancy. Appointments, scans and milestones on a 40-week track,
 * then a list with only the next one open. Booking an item replaces its typical window with the
 * date (shared/nextup.ts). Both of you see it and can book.
 */
export function ComingPage() {
  const p = usePregnancy();
  const { settings } = useStore();
  const viewer = useViewer();
  const [showPast, setShowPast] = useState(false);
  const bookId = location.hash.match(/^#\/weeks\/book\/([\w-]+)/)?.[1] ?? null;
  if (!p) return null;
  const { preg, g } = p;
  const today = localToday();
  const items = whatsComing(preg, today);
  const upcoming = items.filter((i) => !i.past);
  const past = items.filter((i) => i.past);
  const names = namesOf(settings);
  const other = viewer === "partner" ? (preg.momName || names.me) : (preg.partnerName || names.partner);

  return (
    <div className="stack coming-page" style={{ gap: 18 }}>
      <WeeksTabs on="coming" />
      <header>
        <div className="cap">Your pregnancy</div>
        <h1 className="display">What's <em>coming</em></h1>
        {other && <p className="small muted" style={{ margin: "6px 0 0" }}>👥 {viewer === "partner" ? `Shared with ${other}` : `${other} sees this too`}</p>}
      </header>
      <Track items={items} now={g.totalDays / 7} dueDate={preg.dueDate} />
      <ol className="coming-list">
        {upcoming.map((i, n) => <Row key={i.id} item={i} preg={preg} open={bookId ? i.id === bookId : n === 0} book={i.id === bookId} />)}
      </ol>
      <AddOwn preg={preg} />
      {past.length > 0 && (
        <div className="stack" style={{ gap: 8 }}>
          <button className="link-btn small" style={{ alignSelf: "flex-start" }} onClick={() => setShowPast(!showPast)}>{showPast ? "Hide earlier" : `Earlier (${past.length})`}</button>
          {showPast && <ol className="coming-list past">{past.map((i) => <Row key={i.id} item={i} preg={preg} open={false} />)}</ol>}
        </div>
      )}
      <p className="tiny muted">Typical timing; your practice may vary.</p>
    </div>
  );
}

/** Switch between this and the week-by-week grid. */
export function WeeksTabs({ on }: { on: "coming" | "weeks" }) {
  return (
    <div className="tabs weeks-tabs" role="tablist">
      <button role="tab" aria-selected={on === "coming"} onClick={() => (window.location.hash = "#/weeks")}>What's coming</button>
      <button role="tab" aria-selected={on === "weeks"} onClick={() => (window.location.hash = "#/weeks/all")}>Week by week</button>
    </div>
  );
}

const LABEL: Record<string, string> = { "first-visit": "First visit", anatomy: "Anatomy scan", glucose: "Glucose test", gbs: "GBS swab", due: "Due date" };
const MON = (d: string) => fmt(d, { month: "short" });

/** "Jan 6" for a day; "Mar" or "Mar–Apr" for a window, which is when to expect it. */
const whenShort = (i: ComingItem) => {
  if (i.kind !== "window") return day(i.from);
  const a = MON(i.from), b = MON(i.to);
  return a === b ? a : `${a}–${b}`;
};

/**
 * The 40 weeks as one bar in three trimesters, each with the date it ends, filled up to today. Below
 * and above it, the few big moments everyone has (or what's booked), each with its name and when.
 * The full list with exact windows follows underneath.
 */
function Track({ items, now, dueDate }: { items: ComingItem[]; now: number; dueDate: string }) {
  const pct = (w: number) => (Math.min(40, Math.max(0, w)) / 40) * 100;
  const KEY = new Set(["first-visit", "anatomy", "glucose", "gbs", "due"]);
  const marks = items
    .filter((i) => KEY.has(i.sched ?? i.id) && !(i.kind === "booked" && !i.sched))
    .map((i) => ({ i, w: i.kind === "window" ? (i.weekFrom + i.weekTo + 1) / 2 : i.id === "due" ? 40 : i.weekFrom + 0.5 }))
    .sort((a, b) => a.w - b.w);
  // The last day of weeks 13 and 27, and the due date.
  const ends = [14, 28, 40].map((w) => addDays(dueDate, -(280 - w * 7) - (w < 40 ? 1 : 0)));
  const tri = [
    { name: "1st trimester", from: 0, to: 14, end: ends[0] },
    { name: "2nd", from: 14, to: 28, end: ends[1] },
    { name: "3rd", from: 28, to: 40, end: ends[2] },
  ];
  const align = (w: number) => (w < 5 ? "start" : w > 35 ? "end" : "mid");
  return (
    <div className="ctl" role="img" aria-label={`Week ${Math.floor(now)} of 40. ${marks.map((m) => `${LABEL[m.i.sched ?? m.i.id]} ${whenShort(m.i)}`).join(", ")}.`}>
      <p className="ctl-you"><i aria-hidden /> You're {Math.floor(now)} weeks{Math.round((now % 1) * 7) ? `, ${Math.round((now % 1) * 7)} day${Math.round((now % 1) * 7) === 1 ? "" : "s"}` : ""} along · {Math.max(0, Math.round((40 - now) * 7))} days to go</p>
      <div className="ctl-row above">
        {marks.map((m, n) => n % 2 === 0 && (
          <span key={m.i.id} className={`ctl-tag ${align(m.w)}${m.i.kind === "booked" ? " booked" : ""}${m.i.past ? " past" : ""}`} style={{ left: `${pct(m.w)}%` }}>
            <b>{LABEL[m.i.sched ?? m.i.id]}</b><span>{whenShort(m.i)}</span>
          </span>
        ))}
      </div>
      <div className="ctl-bar">
        {tri.map((t) => (
          <span key={t.name} className="ctl-seg" style={{ left: `${pct(t.from)}%`, width: `${pct(t.to) - pct(t.from)}%` }}>
            <i style={{ width: `${Math.min(100, Math.max(0, ((now - t.from) / (t.to - t.from)) * 100))}%` }} />
          </span>
        ))}
        {marks.map((m) => <span key={m.i.id} className={`ctl-pin${m.i.kind === "booked" ? " booked" : ""}${m.i.past ? " past" : ""}`} style={{ left: `${pct(m.w)}%` }} />)}
        <span className="ctl-now" style={{ left: `${pct(now)}%` }} title={`Week ${Math.floor(now)}`} />
      </div>
      <div className="ctl-row below">
        {marks.map((m, n) => n % 2 === 1 && (
          <span key={m.i.id} className={`ctl-tag ${align(m.w)}${m.i.kind === "booked" ? " booked" : ""}${m.i.past ? " past" : ""}`} style={{ left: `${pct(m.w)}%` }}>
            <b>{LABEL[m.i.sched ?? m.i.id]}</b><span>{whenShort(m.i)}</span>
          </span>
        ))}
      </div>
      <div className="ctl-tris">
        {tri.map((t) => (
          <span key={t.name} style={{ width: `${pct(t.to) - pct(t.from)}%` }}>{t.name}<em> · to {day(t.end)}</em></span>
        ))}
      </div>
    </div>
  );
}

function Row({ item: i, preg, open: initial, book = false }: { item: ComingItem; preg: Pregnancy; open: boolean; book?: boolean }) {
  const [open, setOpen] = useState(initial);
  const [booking, setBooking] = useState(book);
  const rowRef = useRef<HTMLLIElement>(null);
  useEffect(() => { if (book) rowRef.current?.scrollIntoView({ block: "center" }); }, [book]);
  const save = useSavePregnancy();
  const when = i.kind === "booked"
    ? [wday(i.from), clock(i.time), i.place].filter(Boolean).join(" · ")
    : i.kind === "window" ? `${day(i.from)} – ${day(i.to)}` : day(i.from);
  const rel = i.past ? "" : i.kind === "window" && i.days <= 0 ? "open now" : inDays(i.days);
  const nudge = i.kind === "window" && !i.optional && !i.past && i.days <= 28;
  const appt = i.kind === "booked" ? preg.appointments.find((a) => a.id === i.id) : undefined;

  return (
    <li ref={rowRef} className={`coming-row ck-${i.kind}${open ? " open" : ""}`}>
      <span className="cr-mark" aria-hidden />
      <div className="cr-body">
        <button className="cr-head" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="cr-title">{i.title}</span>
          <span className="cr-wk">{weeks(i)}</span>
          <span className="cr-when">{when}{rel && <> · <b>{rel}</b></>}{i.optional && <span className="cr-opt"> · optional</span>}</span>
        </button>
        {open && (
          <div className="stack cr-more">
            {i.what && <p className="small">{i.what}</p>}
            {booking ? (
              <BookForm initial={appt} title={i.kind === "booked" ? appt?.title ?? i.title : i.title} kind={i.sched} suggest={i.kind === "window" ? i.from : i.from}
                onCancel={() => setBooking(false)}
                onSave={async (a) => {
                  const rest = preg.appointments.filter((x) => x.id !== a.id);
                  await save({ appointments: [...rest, a] });
                  setBooking(false);
                }} />
            ) : (
              <div className="chip-row">
                {i.kind === "window" && <button className={`btn small${nudge ? " primary" : ""}`} onClick={() => setBooking(true)}>Book it</button>}
                {i.kind === "booked" && appt && <>
                  <button className="btn small" onClick={() => setBooking(true)}>Change</button>
                  <button className="btn ghost small" onClick={() => { if (confirm(`Remove ${appt.title}?`)) save({ appointments: preg.appointments.filter((x) => x.id !== appt.id) }); }}>Remove</button>
                </>}
                {i.kind !== "milestone" && <AskChip q={`What happens at the ${i.title.replace(/^./, (c) => c.toLowerCase())}, and is there anything I should ask?`} label="What happens at it?" />}
              </div>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

/** Date, time and place for an appointment. Booked from a window, it keeps that kind. */
function BookForm({ initial, title: t0, kind, suggest, onSave, onCancel }: {
  initial?: Appointment; title: string; kind: string | null; suggest: string; onSave: (a: Appointment) => Promise<void>; onCancel: () => void;
}) {
  const [a, setA] = useState<Appointment>(initial ?? { id: newId(), date: suggest < localToday() ? localToday() : suggest, title: t0, time: null, place: null, kind });
  const [busy, setBusy] = useState(false);
  return (
    <form className="stack book-form" style={{ gap: 10 }} onSubmit={async (e) => { e.preventDefault(); setBusy(true); try { await onSave({ ...a, title: a.title.trim() || t0 }); } finally { setBusy(false); } }}>
      {!kind && <input type="text" required value={a.title} placeholder="What is it?" onChange={(e) => setA({ ...a, title: e.target.value })} aria-label="Title" />}
      <div className="grid2">
        <label><div className="field-label">Date</div><input type="date" required value={a.date} onChange={(e) => setA({ ...a, date: e.target.value })} /></label>
        <label><div className="field-label">Time</div><input type="time" value={a.time ?? ""} onChange={(e) => setA({ ...a, time: e.target.value || null })} /></label>
      </div>
      <label><div className="field-label">Where</div><input type="text" value={a.place ?? ""} placeholder="e.g. Dr. Lee, 450 Sutter" onChange={(e) => setA({ ...a, place: e.target.value || null })} /></label>
      <div className="row">
        <button className="btn primary small" disabled={busy || !a.date}>{busy ? <span className="spin" /> : "Save"}</button>
        <button type="button" className="btn ghost small" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

/** Anything not on the typical schedule (a dentist visit, a class, a tour). */
function AddOwn({ preg }: { preg: Pregnancy }) {
  const [open, setOpen] = useState(false);
  const save = useSavePregnancy();
  if (!open) return <button className="btn ghost small" style={{ alignSelf: "flex-start" }} onClick={() => setOpen(true)}>+ Add an appointment</button>;
  return (
    <div className="card stack">
      <BookForm title="" kind={null} suggest={localToday()} onCancel={() => setOpen(false)}
        onSave={async (a) => { await save({ appointments: [...preg.appointments, a] }); setOpen(false); }} />
    </div>
  );
}
