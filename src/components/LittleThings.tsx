import { useState } from "react";
import type { Gestation } from "../../shared/pregnancy";
import type { Pregnancy } from "../../shared/types";
import { dailyTodos, type WeekContent } from "../content/pregnancy";
import { readLocal, recentSymptoms, writeLocal } from "../lib/pregnancy";
import { useStore } from "../lib/store";
import { useTodayPlan } from "../lib/todayPlan";

const dayKey = (date: string) => `bloom-bites-${date}`;

/**
 * One thing for today, with the reason. Written by AI for her exact day and rewritten when today's
 * check-in changes, so it answers what she logged (shared plan in src/lib/todayPlan.ts); without AI,
 * picked from the week's list and a symptom she's logged. "Another idea" shows the next one.
 */
export function LittleThings({ g, preg, week, today }: { g: Gestation; preg: Pregnancy; week: WeekContent; today: string }) {
  const { dayLogs } = useStore();
  const { plan, loading } = useTodayPlan(today, { g, preg, week });
  const todos = plan?.todos.length
    ? plan.todos
    : dailyTodos(week, g.days, g.totalDays, recentSymptoms(dayLogs, today, 3));
  const [n, setN] = useState(0);
  const [done, setDone] = useState<string[]>(() => readLocal(dayKey(today), []));
  const item = todos.length ? todos[n % todos.length] : null;
  const isDone = !!item && done.includes(item.t);
  const toggle = () => {
    if (!item) return;
    const next = isDone ? done.filter((x) => x !== item.t) : [...done, item.t];
    setDone(next);
    writeLocal(dayKey(today), next);
  };

  return (
    <section className="card stack bites one-thing" aria-label="One thing for today">
      <div className="row between" style={{ alignItems: "baseline" }}>
        <h3 className="card-h">One thing today</h3>
        {todos.length > 1 && !loading && <button className="cap-link" onClick={() => setN(n + 1)}>Another idea ›</button>}
      </div>
      {loading && !item ? <p className="muted row small"><span className="spin" /> Picking one for today…</p> : item && (
        <label className="one-thing-row">
          <input type="checkbox" checked={isDone} onChange={toggle} />
          <span>
            <b>{item.t}</b>
            {"why" in item && item.why && <small>{item.why}</small>}
          </span>
        </label>
      )}
    </section>
  );
}
