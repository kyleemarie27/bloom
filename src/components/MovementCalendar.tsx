import { useMemo, useState } from "react";
import { addDays, localToday, parseISO, prettyDate } from "../../shared/dates";
import { WORKOUT_LABEL, type Workout } from "../../shared/workouts";
import { api } from "../lib/api";
import { useStore } from "../lib/store";
import type { Tag } from "../../shared/tags";
import { WorkoutSheet } from "./Body";
import { Fold } from "./Fold";

/**
 * Three colors, nothing more: strength, yoga, and cardio (a hike, run, stairs, bike: anything but a walk).
 * Walks are every day, so they stay in the day's list but never color a circle.
 */
type Kind = "strength" | "yoga" | "cardio";
export const KIND_OF = (t: Workout["type"]): Kind | null => (t === "walk" ? null : t === "strength" ? "strength" : t === "yoga" ? "yoga" : "cardio");
const KINDS: Kind[] = ["strength", "yoga", "cardio"];
// Berry, ice and honey: three hues apart, so a split circle still reads at a glance.
const KIND_COLOR: Record<Kind, string> = { strength: "var(--brand)", yoga: "var(--accent)", cardio: "#d6b47c" };
const KIND_LABEL: Record<Kind, string> = { strength: "Strength", yoga: "Yoga", cardio: "Cardio" };
const meditated = (t: Tag) => t.name === "Meditation";

/** The folded day's note: "2 workouts · meditated", or "Nothing logged". */
const dayMeta = (workouts: number, calm: number) =>
  [workouts && `${workouts} ${workouts === 1 ? "workout" : "workouts"}`, calm && "meditated"].filter(Boolean).join(" · ") || "Nothing logged";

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
  const { workouts, tags, reload } = useStore();
  const today = localToday();
  const [sel, setSel] = useState<string | null>(today);
  const [logging, setLogging] = useState(false);
  const first = parseISO(cursor);
  const gridStart = addDays(cursor, -first.getUTCDay());
  // Only the weeks the month needs, so the key sits right under the last row.
  const inMonth = parseISO(addDays(addDays(cursor, 32).slice(0, 8) + "01", -1)).getUTCDate();
  const days = Array.from({ length: Math.ceil((first.getUTCDay() + inMonth) / 7) * 7 }, (_, i) => addDays(gridStart, i));
  const byDate = useMemo(() => {
    const m = new Map<string, Workout[]>();
    for (const w of workouts) m.set(w.date, [...(m.get(w.date) ?? []), w]);
    return m;
  }, [workouts]);
  const calm = useMemo(() => {
    const m = new Map<string, Tag[]>();
    for (const t of tags) if (meditated(t)) m.set(t.date, [...(m.get(t.date) ?? []), t]);
    return m;
  }, [tags]);
  const month = cursor.slice(0, 7);
  const counts = KINDS.map((k) => ({ k, n: [...byDate].filter(([d, ws]) => d.slice(0, 7) === month && ws.some((w) => KIND_OF(w.type) === k)).length }));
  const calmDays = [...calm.keys()].filter((d) => d.slice(0, 7) === month).length;
  const sessions = sel ? calm.get(sel) ?? [] : [];
  const selected = sel ? byDate.get(sel) ?? [] : [];

  return (
    <div className="stack">
      <div className="mcal">
        {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => <div key={i} className="dow">{d}</div>)}
        {days.map((d) => {
          const ws = byDate.get(d) ?? [];
          const kinds = KINDS.filter((k) => ws.some((w) => KIND_OF(w.type) === k));
          const bg = fill(kinds);
          const star = calm.has(d);
          return (
            <button key={d} onClick={() => setSel(d)} aria-label={`${prettyDate(d, true)}: ${[...kinds.map((k) => KIND_LABEL[k]), ...(star ? ["meditation"] : [])].join(", ") || "nothing logged"}`}
              className={[d.slice(0, 7) !== month && "out", d === today && "today", d === sel && "sel", bg && "done", star && "calm"].filter(Boolean).join(" ")}>
              {/* A meditation day shows the star where the date was. */}
              <span className="mc" style={bg ? { background: bg } : undefined}>{star ? "★" : parseISO(d).getUTCDate()}</span>
            </button>
          );
        })}
      </div>
      <div className="mcal-sum">
        {counts.map(({ k, n }) => <span key={k}><i style={{ background: KIND_COLOR[k] }} />{KIND_LABEL[k]} <b>{n}</b></span>)}
        <span><span className="mc-star-key">★</span>Meditation <b>{calmDays}</b></span>
      </div>
      {sel && (
        <Fold key={sel} title={prettyDate(sel, true)} meta={dayMeta(selected.length, sessions.length)}>
          {sel <= today && <button className="btn" style={{ alignSelf: "flex-start" }} onClick={() => setLogging(true)}>＋ Log</button>}
          {selected.length === 0 && sessions.length === 0 && <p className="muted small">Nothing logged.</p>}
          {sessions.map((t, i) => (
            <div key={`m${t.id ?? i}`} className="row small">
              <span><span className="mc-star-key">★</span><b>Meditation</b>{t.amount ? ` · ${t.amount} min` : ""}
                <span className="muted"> · {t.source === "oura" ? "Oura" : t.source === "health" ? "Apple Health" : "logged"}</span></span>
            </div>
          ))}
          {selected.map((w) => (
            <div key={w.id} className="row between small">
              <span>
                <i className="type-dot" style={{ background: KIND_OF(w.type) ? KIND_COLOR[KIND_OF(w.type)!] : "var(--line)" }} /> <b>{w.label || WORKOUT_LABEL[w.type]}</b>
                {w.minutes ? ` · ${w.minutes} min` : ""}
                <span className="muted"> · {w.source.split("+").map((s) => (s === "manual" ? "logged" : s === "oura" ? "Oura" : s === "health" ? "Apple Health" : s === "strava" ? "Strava" : s)).join(" + ")}</span>
              </span>
              <button className="btn ghost danger" onClick={async () => {
                if (!confirm("Remove this workout?")) return;
                await api.deleteWorkout(w.id!);
                await reload();
              }}>Remove</button>
            </div>
          ))}
          {logging && <WorkoutSheet date={sel} onClose={() => setLogging(false)} />}
        </Fold>
      )}
    </div>
  );
}
