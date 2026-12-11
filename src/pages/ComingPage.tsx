import { useEffect, useRef, useState } from "react";
import { localToday } from "../../shared/dates";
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
      <Track items={items} now={g.totalDays / 7} />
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
      <p className="tiny muted">Windows are typical timing; your practice may do things a little earlier or later.</p>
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

const LABEL: Record<string, string> = { "first-visit": "1st visit", anatomy: "Anatomy", glucose: "Glucose", due: "Due" };

/** The 40 weeks as one line: where you are, and a mark for each item. */
function Track({ items, now }: { items: ComingItem[]; now: number }) {
  const W = 340, x = (w: number) => 10 + (Math.min(40, Math.max(0, w)) / 40) * (W - 20);
  const y = 34;
  // The ones everyone has, plus anything booked: the rest is in the list.
  const TRACK = new Set(["first-visit", "anatomy", "glucose", "tdap", "gbs", "t2", "t3", "due"]);
  const marks = items.filter((i) => i.kind === "booked" || TRACK.has(i.sched ?? i.id));
  return (
    <svg className="coming-track" viewBox={`0 0 ${W} 74`} width="100%" role="img" aria-label={`Week ${Math.floor(now)} of 40`}>
      <line x1={x(0)} y1={y} x2={x(40)} y2={y} className="ct-line" />
      <line x1={x(0)} y1={y} x2={x(now)} y2={y} className="ct-done" />
      {[13.5, 27.5].map((w) => <line key={w} x1={x(w)} y1={y - 6} x2={x(w)} y2={y + 6} className="ct-turn" />)}
      {[["I", 6.5], ["II", 20.5], ["III", 34]].map(([t, w]) => <text key={t} x={x(w as number)} y={68} className="ct-tri" textAnchor="middle">{t}</text>)}
      {marks.map((i) => {
        const cx = x(i.kind === "window" ? (i.weekFrom + i.weekTo) / 2 : i.weekFrom);
        const label = LABEL[i.sched ?? i.id];
        return (
          <g key={i.id} className={`ct-mark ${i.kind}${i.past ? " past" : ""}`}>
            {i.kind === "milestone"
              ? <rect x={cx - 4} y={y - 4} width={8} height={8} transform={`rotate(45 ${cx} ${y})`} />
              : <circle cx={cx} cy={y} r={i.kind === "booked" ? 5 : 4.5} />}
            {label && <text x={cx} y={y - 13} textAnchor="middle" className="ct-label">{label}</text>}
          </g>
        );
      })}
      <circle cx={x(now)} cy={y} r={7} className="ct-now" />
    </svg>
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
