import { useState } from "react";
import { addDays, localToday, prettyDate } from "../../shared/dates";
import { datePregnancy, dueDateFrom, gaLabel, gestation, type DatingMethod } from "../../shared/pregnancy";
import type { Pregnancy } from "../../shared/types";
import { useStore } from "../lib/store";

const METHODS: { id: DatingMethod; label: string; field: string; hint: string }[] = [
  { id: "ovulation", label: "Ovulation", field: "Ovulation day", hint: "Best when your last cycle was irregular. Due date = ovulation + 38 weeks." },
  { id: "lmp", label: "Last period", field: "First day of your last period", hint: "The standard way. Due date = that day + 40 weeks." },
  { id: "doctor", label: "Doctor's date", field: "Due date", hint: "From your doctor or the dating ultrasound. This one wins once you have it." },
];

/**
 * Change how the due date is set: from ovulation, the last period, or a date from the doctor
 * (shared/pregnancy.ts → datePregnancy). Shows what it changes before saving. Everything keyed off
 * the due date (the hero, weeks, What's coming, calls) follows.
 */
export function DueDateEditor({ preg }: { preg: Pregnancy }) {
  const { settings, setSettings, model } = useStore();
  const tracked = (() => {
    const est = dueDateFrom(model, preg.positiveTestDate);
    return est.source === "ovulation" ? addDays(est.dueDate, -266) : null;
  })();
  const startFor = (m: DatingMethod) =>
    m === "ovulation" ? preg.ovulationDate ?? (preg.dueDateSource === "ovulation" ? addDays(preg.dueDate, -266) : tracked ?? "")
    : m === "lmp" ? preg.lmp : preg.dueDate;
  const initial: DatingMethod = preg.dueDateSource === "ovulation" ? "ovulation" : preg.dueDateSource === "lmp" ? "lmp" : "doctor";
  const [method, setMethod] = useState<DatingMethod>(initial);
  const [date, setDate] = useState(startFor(initial));
  const [saved, setSaved] = useState(false);
  const m = METHODS.find((x) => x.id === method)!;
  const result = date ? datePregnancy(method, date, preg.positiveTestDate) : null;
  const ok = result && !("error" in result) ? result : null;
  const changed = !!ok && (ok.dueDate !== preg.dueDate || ok.source !== (preg.dueDateSource === "scan" ? "doctor" : preg.dueDateSource));

  const save = async () => {
    if (!ok) return;
    await setSettings({ ...settings, pregnancy: { ...preg, dueDate: ok.dueDate, lmp: ok.lmp, dueDateSource: ok.source, ovulationDate: ok.ovulationDate, datedBy: null } });
    setSaved(true);
    setTimeout(() => setSaved(false), 1800);
  };

  return (
    <div className="stack due-editor" style={{ gap: 10 }}>
      <div className="field-label" style={{ marginBottom: 0 }}>Set your due date from</div>
      <div className="seg small-seg" role="tablist">
        {METHODS.map((x) => (
          <button key={x.id} role="tab" aria-selected={method === x.id} className={method === x.id ? "on" : ""}
            onClick={() => { setMethod(x.id); setDate(startFor(x.id)); }}>{x.label}</button>
        ))}
      </div>
      <p className="tiny muted" style={{ margin: 0 }}>{m.hint}</p>
      <label>
        <div className="field-label">{m.field}</div>
        <input type="date" value={date} max={method === "doctor" ? undefined : localToday()} onChange={(e) => setDate(e.target.value)} />
      </label>
      {method === "ovulation" && tracked && date !== tracked && (
        <button className="link-btn small" style={{ alignSelf: "flex-start" }} onClick={() => setDate(tracked)}>Use the ovulation Bloom tracked: {prettyDate(tracked)}</button>
      )}
      {result && "error" in result && <p className="small">{result.error}</p>}
      {ok && changed && (
        <p className="small due-preview">
          Due <b>{prettyDate(ok.dueDate)}, {ok.dueDate.slice(0, 4)}</b> · you'd be <b>{gaLabel(gestation(localToday(), { dueDate: ok.dueDate }))}</b> today
          <span className="muted"> (now {prettyDate(preg.dueDate)})</span>
        </p>
      )}
      <button className="btn primary" style={{ alignSelf: "flex-start" }} onClick={save} disabled={!changed}>{saved ? "Saved ✓" : "Save due date"}</button>
    </div>
  );
}
