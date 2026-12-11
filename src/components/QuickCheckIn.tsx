import { useState } from "react";
import { addDays } from "../../shared/dates";
import { prenatalChange, prenatalRoutine, slotFor, type MealItem } from "../../shared/food";
import { api } from "../lib/api";
import { PrenatalSetup } from "./PrenatalSetup";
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
  const { byDate, saveDay, meals, combos, reload } = useStore();
  const routine = prenatalRoutine(combos);
  const [setup, setSetup] = useState(false);
  const log: DayLog = byDate.get(today) ?? { date: today };
  const yesterday = addDays(today, -1);
  const prenatal = !!log.preg?.prenatal;
  const moods = moodList(log);
  // The tap records the check-in, and with a routine saved, adds or removes the day's prenatal entry.
  // Saving the routine after today's tap: today's entry is redone with what was just saved.
  const relog = async (items: MealItem[]) => {
    if (!prenatal) return;
    const old = prenatalChange(meals, today, false, routine).remove;
    for (const id of old) await api.deleteMeal(id);
    await api.saveMeal({ date: today, slot: slotFor(new Date()), items, source: "prenatal" });
  };
  const togglePrenatal = async () => {
    const on = !prenatal;
    saveDay({ ...log, preg: { ...log.preg, prenatal: on } });
    const change = prenatalChange(meals, today, on, routine, slotFor(new Date()));
    if (!change.add && !change.remove.length) return;
    try {
      if (change.add) await api.saveMeal(change.add);
      for (const id of change.remove) await api.deleteMeal(id);
      await reload();
    } catch { /* the check-in is saved; Nourish catches up on the next load */ }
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
      <button className="prenatal-row" aria-pressed={prenatal} onClick={togglePrenatal}>
        <span className="pr-icon" aria-hidden>💊</span>
        <span><b>{prenatal ? "Prenatal taken" : "Took my prenatal"}</b>
          <small>{!routine ? (prenatal ? "Logged for today" : "Tap when you've taken it") : prenatal ? "Added to today's nutrients" : "Tap to add it to today's nutrients"}</small></span>
        <span className="pr-check" aria-hidden>✓</span>
      </button>
      <button className="link-btn small" onClick={() => setSetup(true)}>
        {routine ? `Your prenatal: ${routine.items.map((i) => i.name).join(", ")} · Edit` : "Add what's in your prenatal so it counts toward Nourish ›"}
      </button>
      {setup && <PrenatalSetup onClose={() => setSetup(false)} afterSave={relog} />}
      {!byDate.has(yesterday) && <a className="small muted" href={`#/day/${yesterday}`}>Log yesterday ›</a>}
    </section>
  );
}
