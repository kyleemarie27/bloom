import { useMemo, useState } from "react";
import { addDays, localToday, parseISO, prettyDate } from "../../shared/dates";
import { WORKOUT_LABEL, type Workout } from "../../shared/workouts";
import { api } from "../lib/api";
import { useStore } from "../lib/store";
import { WorkoutSheet } from "./Body";

/** Three colors, nothing more: strength, yoga, and everything that gets the heart up (cardio, hikes, walks). */
type Kind = "strength" | "yoga" | "cardio";
const KIND_OF = (t: Workout["type"]): Kind => (t === "strength" ? "strength" : t === "yoga" ? "yoga" : "cardio");
const KINDS: Kind[] = ["strength", "yoga", "cardio"];
// Berry, ice and honey: three hues apart, so a split circle still reads at a glance.
const KIND_COLOR: Record<Kind, string> = { strength: "var(--brand)", yoga: "var(--accent)", cardio: "#d6b47c" };
const KIND_LABEL: Record<Kind, string> = { strength: "Strength", yoga: "Yoga", cardio: "Cardio" };

/** A filled circle, split in slices when a day had more than one kind. */
function fill(kinds: Kind[]): string | undefined {
  if (!kinds.length) return undefined;
  if (kinds.length === 1) return KIND_COLOR[kinds[0]];
  const step = 360 / kinds.length;
  return `conic-gradient(${kinds.map((k, i) => `${KIND_COLOR[k]} ${i * step}deg ${(i + 1) * step}deg`).join(", ")})`;
}

/**
 * Calendar → Movement: a month of circles. A day with a workout is a filled circle in its color
 * (strength, yoga, cardio); tap a day to see, add or remove its sessions.
 */
export function MovementCalendar({ cursor }: { cursor: string }) {
  const { workouts, reload } = useStore();
  const today = localToday();
  const [sel, setSel] = useState<string | null>(today);
  const [logging, setLogging] = useState(false);
  const first = parseISO(cursor);
  const gridStart = addDays(cursor, -first.getUTCDay());
  const days = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  const byDate = useMemo(() => {
    const m = new Map<string, Workout[]>();
    for (const w of workouts) m.set(w.date, [...(m.get(w.date) ?? []), w]);
    return m;
  }, [workouts]);
  const month = cursor.slice(0, 7);
  const counts = KINDS.map((k) => ({ k, n: [...byDate].filter(([d, ws]) => d.slice(0, 7) === month && ws.some((w) => KIND_OF(w.type) === k)).length }));
  const active = [...byDate.keys()].filter((d) => d.slice(0, 7) === month).length;
  const selected = sel ? byDate.get(sel) ?? [] : [];

  return (
    <div className="stack">
      <div className="mcal-sum">
        <span><b>{active}</b> {active === 1 ? "day" : "days"} moved</span>
        {counts.map(({ k, n }) => <span key={k}><i style={{ background: KIND_COLOR[k] }} />{KIND_LABEL[k]} <b>{n}</b></span>)}
      </div>
      <div className="mcal">
        {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => <div key={i} className="dow">{d}</div>)}
        {days.map((d) => {
          const ws = byDate.get(d) ?? [];
          const kinds = KINDS.filter((k) => ws.some((w) => KIND_OF(w.type) === k));
          const bg = fill(kinds);
          return (
            <button key={d} onClick={() => setSel(d)} aria-label={`${prettyDate(d, true)}: ${kinds.length ? kinds.map((k) => KIND_LABEL[k]).join(", ") : "no workouts"}`}
              className={[d.slice(0, 7) !== month && "out", d === today && "today", d === sel && "sel", bg && "done"].filter(Boolean).join(" ")}>
              <span className="mc" style={bg ? { background: bg } : undefined}>{parseISO(d).getUTCDate()}</span>
            </button>
          );
        })}
      </div>
      {sel && (
        <div className="card stack">
          <div className="row between">
            <h2>{prettyDate(sel, true)}</h2>
            {sel <= today && <button className="btn" onClick={() => setLogging(true)}>＋ Log</button>}
          </div>
          {selected.length === 0 ? <p className="muted small">Nothing logged.</p> : selected.map((w) => (
            <div key={w.id} className="row between small">
              <span>
                <i className="type-dot" style={{ background: KIND_COLOR[KIND_OF(w.type)] }} /> <b>{w.label || WORKOUT_LABEL[w.type]}</b>
                {w.minutes ? ` · ${w.minutes} min` : ""}
                <span className="muted"> · {w.source.split("+").map((s) => (s === "manual" ? "logged" : s === "oura" ? "Oura" : s === "health" ? "Apple Health" : s)).join(" + ")}</span>
              </span>
              <button className="btn ghost danger" onClick={async () => {
                if (!confirm("Remove this workout?")) return;
                await api.deleteWorkout(w.id!);
                await reload();
              }}>Remove</button>
            </div>
          ))}
          {logging && <WorkoutSheet date={sel} onClose={() => setLogging(false)} />}
        </div>
      )}
    </div>
  );
}
