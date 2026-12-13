import { useState } from "react";
import { addDays } from "../../shared/dates";
import { usePrenatalFood, type PrenatalTap } from "../lib/prenatal";
import { PrenatalSetup } from "./PrenatalSetup";
import { HabitChips } from "./LogParts";
import type { DayLog, Pregnancy } from "../../shared/types";
import { useStore } from "../lib/store";
import { SymptomPicker } from "./SymptomPicker";

/** Five moods as faces. Each maps onto the mood field the Log page uses. */
const MOODS: { mood: string; icon: string; label: string }[] = [
  { mood: "Happy", icon: "😊", label: "Good" },
  { mood: "Calm", icon: "😐", label: "Okay" },
  { mood: "Sad", icon: "😔", label: "Low" },
  { mood: "Anxious", icon: "😟", label: "Worried" },
  { mood: "Irritable", icon: "😤", label: "Cranky" },
];

const moodList = (l: DayLog) => (l.mood ?? "").split(",").map((m) => m.trim()).filter(Boolean);

/**
 * Today's check-in: mood, symptoms and the prenatal, all saving on tap. Bleeding, pain, warning
 * signs and vitals live on the Log page ("Details"), which is also where other days are logged.
 */
export function QuickCheckIn({ today, preg }: { today: string; preg: Pregnancy }) {
  const { byDate, saveDay } = useStore();
  const prenatalFood = usePrenatalFood();
  const { parts } = prenatalFood;
  const [setup, setSetup] = useState(false);
  const log: DayLog = byDate.get(today) ?? { date: today };
  const yesterday = addDays(today, -1);
  const moods = moodList(log);
  // The tap records the check-in, and with a routine saved, adds or removes that part's prenatal entry.
  const toggle = (t: PrenatalTap) => {
    const on = !log.preg?.[t.flag];
    saveDay({ ...log, preg: { ...log.preg, [t.flag]: on } });
    prenatalFood.apply(today, on, t);
  };
  const toggleMood = (m: string) => {
    const rest = moods.filter((x) => x !== m);
    saveDay({ ...log, mood: (moods.includes(m) ? rest : [...rest, m]).join(", ") || null });
  };

  return (
    <section className="card stack" aria-label="How are you feeling today?">
      <div className="row between" style={{ alignItems: "baseline" }}>
        <h3 className="card-h">Check-in</h3>
        <a className="cap-link" href={`#/day/${today}`}>Details ›</a>
      </div>
      <div className="feelings">
        {MOODS.map((f) => (
          <button key={f.mood} className="feeling" aria-pressed={moods.includes(f.mood)} onClick={() => toggleMood(f.mood)}>
            <span aria-hidden>{f.icon}</span>{f.label}
          </button>
        ))}
      </div>
      <SymptomPicker log={log} since={preg.lmp} onChange={saveDay} label="" compact />
      <div className={`prenatal-taps${prenatalFood.taps.length > 1 ? " two" : ""}`}>
      {prenatalFood.taps.map((t) => {
        const on = !!log.preg?.[t.flag];
        const title = t.part === "all" ? (on ? "Prenatal taken" : "Took my prenatal") : `${t.label}${on ? " taken" : ""}`;
        return (
          <button key={t.part} className="prenatal-row" aria-pressed={on} onClick={() => toggle(t)}>
            <span className="pr-icon" aria-hidden>{t.part === "pm" ? "🌙" : "💊"}</span>
            <span><b>{title}</b>
              <small>{!t.routine ? (on ? "Logged for today" : "Tap when you've taken it") : on ? "Added to today's nutrients" : t.routine.items.map((i) => i.name).join(", ")}</small></span>
            <span className="pr-check" aria-hidden>✓</span>
          </button>
        );
      })}
      </div>
      {parts.am || parts.pm
        ? <button className="link-btn small" onClick={() => setSetup(true)}>Edit your prenatal</button>
        : <button className="btn prenatal-add" onClick={() => setSetup(true)}>💊 Add your prenatal<small>Snap the label once; each tap then counts toward Nourish</small></button>}
      <HabitChips date={today} pregnant />
      {setup && <PrenatalSetup onClose={() => setSetup(false)} afterSave={(am, pm) => prenatalFood.relog(today, log.preg, am, pm)} />}
      {!byDate.has(yesterday) && <a className="small muted" href={`#/day/${yesterday}`}>Log yesterday ›</a>}
    </section>
  );
}
