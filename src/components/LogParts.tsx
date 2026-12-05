import { useEffect, useRef, useState } from "react";
import { localToday } from "../../shared/dates";
import { cleanDayEntry, type DayEntry, type DayFields } from "../../shared/dayEntry";
import { MEAL_SLOTS, SLOT_LABEL, totals, type MealItem } from "../../shared/food";
import { normTag, tagAmount, tagChoices, tagDef, type Tag } from "../../shared/tags";
import { WORKOUT_TYPES } from "../../shared/workouts";
import { api } from "../lib/api";
import { useStore } from "../lib/store";
import { FoodSheet, MealReview } from "./Food";

const fmt = (v: number) => Math.round(v).toLocaleString("en-US");
const timeOf = (iso?: string | null) => (iso ? new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "");

/** The phone's own speech-to-text, kept running until she taps stop. Null where the browser has none. */
function useDictation(onText: (t: string) => void) {
  const Speech = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  const [on, setOn] = useState(false);
  const rec = useRef<any>(null);
  const base = useRef("");
  useEffect(() => () => rec.current?.stop(), []);
  if (!Speech) return null;
  return {
    on,
    toggle: (current: string) => {
      if (on) return rec.current?.stop();
      const r = new Speech();
      r.lang = "en-US";
      r.continuous = true;
      r.interimResults = true;
      base.current = current ? `${current.trim()} ` : "";
      r.onresult = (e: any) => onText(base.current + Array.from(e.results).map((x: any) => x[0].transcript).join(" "));
      r.onend = () => setOn(false);
      r.onerror = () => setOn(false);
      rec.current = r;
      setOn(true);
      r.start();
    },
  };
}

/**
 * "Tell Bloom about your day": talk or type, Claude sorts it into meals, tags, workouts and how she
 * felt, and she checks every row before it's saved.
 */
export function DayStory({ date }: { date: string }) {
  const { reload } = useStore();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [entry, setEntry] = useState<DayEntry | null>(null);
  const [done, setDone] = useState("");
  const mic = useDictation(setText);

  const read = async () => {
    setBusy(true);
    setErr("");
    try {
      const e = await api.readDay(date, text);
      e.warnings = e.warnings.filter((w) => !/demo mode/.test(w));
      setEntry(e);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card stack story-card">
      <h2>Tell Bloom about your day</h2>
      <p className="small muted">What you ate, how you moved, how you felt, anything that happened. Bloom sorts it into food, tags and your log, and you check it before it saves.</p>
      <textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} aria-label="Your day"
        placeholder="e.g. Yoga at 7, eggs for breakfast, a stressful afternoon, wine with dinner…" />
      <div className="row wrap">
        {mic && <button className={`btn${mic.on ? " recording" : ""}`} onClick={() => mic.toggle(text)}>{mic.on ? "■ Stop" : "🎙 Talk"}</button>}
        <button className="btn primary" style={{ flex: 1 }} disabled={!text.trim() || busy || mic?.on} onClick={read}>{busy ? "Reading…" : "Sort it out"}</button>
      </div>
      {!mic && <p className="tiny muted">Tap the mic on your keyboard to talk instead of typing.</p>}
      {err && <div className="notice warn small">{err}</div>}
      {done && <div className="notice small">{done}</div>}
      {entry && (
        <StoryReview entry={entry} onChange={setEntry} onClose={() => setEntry(null)} onSaved={async (msg) => {
          setEntry(null);
          setText("");
          setDone(msg);
          await reload();
        }} />
      )}
    </div>
  );
}

/** Every row the story produced, editable, with one Save for all of it. */
function StoryReview({ entry, onChange, onClose, onSaved }: { entry: DayEntry; onChange: (e: DayEntry) => void; onClose: () => void; onSaved: (msg: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (patch: Partial<DayEntry>) => onChange({ ...entry, ...patch });
  const setDay = (patch: Partial<DayFields>) => {
    const day = { ...entry.day, ...patch };
    for (const k of Object.keys(day) as (keyof DayFields)[]) if (day[k] === undefined) delete day[k];
    set({ day });
  };
  const clean = cleanDayEntry(entry);
  const count = clean.meals.length + clean.tags.length + clean.workouts.length + (Object.keys(clean.day).length ? 1 : 0);

  const save = async () => {
    setBusy(true);
    setErr("");
    try {
      await api.saveDayStory(entry);
      const parts = [
        clean.meals.length && `${clean.meals.length} ${clean.meals.length === 1 ? "meal" : "meals"}`,
        clean.tags.length && `${clean.tags.length} ${clean.tags.length === 1 ? "tag" : "tags"}`,
        clean.workouts.length && `${clean.workouts.length} ${clean.workouts.length === 1 ? "workout" : "workouts"}`,
        Object.keys(clean.day).length && "your log",
      ].filter(Boolean);
      onSaved(`Saved ${parts.join(", ")}. You can undo the whole story in Settings → Import.`);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="backdrop" onClick={onClose}>
      <div className="sheet stack" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Check your day">
        <div className="row between"><h2>Check it over</h2><button className="btn ghost" onClick={onClose} aria-label="Close">✕</button></div>
        {entry.warnings.length > 0 && <div className="notice small">{entry.warnings.join(" ")}</div>}
        {count === 0 && <p className="small muted">Bloom didn't find anything to log in that. Try adding what you ate or did.</p>}

        {entry.meals.map((m, i) => (
          <div key={i} className="story-section stack">
            <div className="row between">
              <div className="chips">
                {MEAL_SLOTS.map((s) => <button key={s} className="chip" aria-pressed={m.slot === s} onClick={() => set({ meals: entry.meals.map((x, k) => (k === i ? { ...x, slot: s } : x)) })}>{SLOT_LABEL[s]}</button>)}
              </div>
              <button className="btn ghost" aria-label="Remove this meal" onClick={() => set({ meals: entry.meals.filter((_, k) => k !== i) })}>✕</button>
            </div>
            <MealReview items={m.items} warnings={[]} onItems={(items: MealItem[]) => set({ meals: entry.meals.map((x, k) => (k === i ? { ...x, items } : x)) })} />
          </div>
        ))}

        {entry.tags.length > 0 && (
          <div className="story-section stack" style={{ gap: 6 }}>
            <span className="field-label">Tags</span>
            {entry.tags.map((t, i) => (
              <div key={i} className="row" style={{ gap: 6 }}>
                <span style={{ flex: 2 }}>{tagDef(t.name)?.emoji ?? "🏷️"} {t.name}{t.at ? <span className="muted small"> · {timeOf(t.at)}</span> : null}</span>
                {tagDef(t.name)?.unit && (
                  <label className="row small" style={{ gap: 4, flex: 1 }}>
                    <input type="number" inputMode="decimal" min={0} value={t.amount ?? ""} onChange={(e) => set({ tags: entry.tags.map((x, k) => (k === i ? { ...x, amount: e.target.value === "" ? null : Number(e.target.value) } : x)) })} aria-label={`${t.name} amount`} />
                    <span className="muted">{tagDef(t.name)?.unit}</span>
                  </label>
                )}
                <button className="btn ghost" aria-label={`Remove ${t.name}`} onClick={() => set({ tags: entry.tags.filter((_, k) => k !== i) })}>✕</button>
              </div>
            ))}
          </div>
        )}

        {entry.workouts.length > 0 && (
          <div className="story-section stack" style={{ gap: 6 }}>
            <span className="field-label">Movement</span>
            {entry.workouts.map((w, i) => (
              <div key={i} className="row" style={{ gap: 6 }}>
                <select value={w.type} onChange={(e) => set({ workouts: entry.workouts.map((x, k) => (k === i ? { ...x, type: e.target.value as typeof w.type } : x)) })} aria-label="Type" style={{ flex: 1 }}>
                  {WORKOUT_TYPES.map((t) => <option key={t} value={t}>{t[0].toUpperCase() + t.slice(1)}</option>)}
                </select>
                <label className="row small" style={{ gap: 4, flex: 1 }}>
                  <input type="number" inputMode="numeric" min={0} value={w.minutes ?? ""} onChange={(e) => set({ workouts: entry.workouts.map((x, k) => (k === i ? { ...x, minutes: e.target.value === "" ? null : Number(e.target.value) } : x)) })} aria-label="Minutes" />
                  <span className="muted">min</span>
                </label>
                <button className="btn ghost" aria-label="Remove workout" onClick={() => set({ workouts: entry.workouts.filter((_, k) => k !== i) })}>✕</button>
              </div>
            ))}
            <span className="tiny muted">If Oura or Apple Health also has it, Bloom keeps one.</span>
          </div>
        )}

        {Object.keys(entry.day).length > 0 && (
          <div className="story-section stack" style={{ gap: 6 }}>
            <span className="field-label">Your log</span>
            <div className="chips">
              {entry.day.flow && <button className="chip" onClick={() => setDay({ flow: undefined })}>Flow: {entry.day.flow} ✕</button>}
              {entry.day.intercourse && <button className="chip" onClick={() => setDay({ intercourse: undefined })}>♥ ✕</button>}
              {entry.day.cervical_mucus && <button className="chip" onClick={() => setDay({ cervical_mucus: undefined })}>Mucus: {entry.day.cervical_mucus.replace("_", " ")} ✕</button>}
              {entry.day.mood?.map((m) => <button key={m} className="chip" onClick={() => setDay({ mood: entry.day.mood!.filter((x) => x !== m) })}>{m} ✕</button>)}
              {entry.day.symptoms?.map((m) => <button key={m} className="chip" onClick={() => setDay({ symptoms: entry.day.symptoms!.filter((x) => x !== m) })}>{m} ✕</button>)}
            </div>
            {entry.day.notes !== undefined && <textarea rows={2} value={entry.day.notes ?? ""} onChange={(e) => setDay({ notes: e.target.value || undefined })} aria-label="Note" />}
            <span className="tiny muted">Added to what's already logged; nothing there is replaced.</span>
          </div>
        )}

        {err && <div className="notice warn small">{err}</div>}
        <div className="row wrap">
          <button className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" style={{ flex: 1 }} disabled={busy || count === 0} onClick={save}>{busy ? "Saving…" : "Save all"}</button>
        </div>
      </div>
    </div>
  );
}

/** Tags for a day: one tap to add, her most-used first, with amounts for the ones that have them. */
export function TagsCard({ date }: { date: string }) {
  const { tags, addTag, removeTag } = useStore();
  const [own, setOwn] = useState("");
  const [more, setMore] = useState(false);
  const [err, setErr] = useState("");
  const today = localToday();
  const logged = tags.filter((t) => t.date === date);
  const choices = tagChoices(tags, today);
  const shown = more ? choices : choices.slice(0, 10);
  const run = (fn: () => Promise<void>) => fn().catch((e) => setErr((e as Error).message));
  const add = (name: string) => {
    const def = tagDef(name);
    const existing = logged.find((t) => t.name === normTag(name));
    // A second tap on one with an amount adds to it (another drink); on a plain tag it does nothing.
    if (existing) return def?.unit && existing.id ? run(() => addTag({ ...existing, amount: (existing.amount ?? 0) + (def.step ?? 1) })) : undefined;
    return run(() => addTag({ date, name, amount: def?.unit ? def.step ?? null : null, at: date === today ? new Date().toISOString() : null }));
  };

  return (
    <div className="card stack">
      <h2>Tags</h2>
      {logged.length > 0 && (
        <div className="stack" style={{ gap: 4 }}>
          {logged.map((t) => {
            const def = tagDef(t.name);
            return (
              <div key={t.id} className="row between small tag-line">
                <span>{def?.emoji ?? "🏷️"} <b>{t.name}</b>{t.amount != null ? ` · ${tagAmount(t)}` : ""}<span className="muted">{t.at ? ` · ${timeOf(t.at)}` : ""}{t.source && t.source !== "manual" && t.source !== "voice" ? ` · from ${t.source === "health" ? "Apple Health" : "Oura"}` : ""}</span></span>
                <span className="row" style={{ gap: 2 }}>
                  {def?.unit && t.id && (t.amount ?? 0) > (def.step ?? 1) && <button className="btn ghost" aria-label={`Less ${t.name}`} onClick={() => run(() => addTag({ ...t, amount: (t.amount ?? 0) - (def.step ?? 1) }))}>−</button>}
                  {def?.unit && t.id && <button className="btn ghost" aria-label={`More ${t.name}`} onClick={() => run(() => addTag({ ...t, amount: (t.amount ?? 0) + (def.step ?? 1) }))}>＋</button>}
                  <button className="btn ghost" aria-label={`Remove ${t.name}`} onClick={() => t.id && run(() => removeTag(t.id!))}>✕</button>
                </span>
              </div>
            );
          })}
        </div>
      )}
      <div className="chips">
        {shown.map((c) => (
          <button key={c.name} className="chip" aria-pressed={logged.some((t) => t.name === c.name)} onClick={() => add(c.name)}>{c.emoji} {c.name}</button>
        ))}
        {!more && choices.length > 10 && <button className="chip ghost-chip" onClick={() => setMore(true)}>More…</button>}
      </div>
      <form className="row" style={{ gap: 6 }} onSubmit={(e) => { e.preventDefault(); if (own.trim()) { add(own); setOwn(""); } }}>
        <input type="text" value={own} onChange={(e) => setOwn(e.target.value)} placeholder="Your own tag, e.g. cold plunge" aria-label="Your own tag" style={{ flex: 1 }} />
        <button className="btn" disabled={!own.trim()}>Add</button>
      </form>
      {err && <div className="notice warn small">{err}</div>}
      <p className="tiny muted">Meditation comes in on its own from Oura and Apple Health.</p>
    </div>
  );
}

/** The day's meals, with Log food (say, snap, or tap) and a way to the full food view. */
export function MealsCard({ date }: { date: string }) {
  const { meals, reload, setTargets } = useStore();
  const [open, setOpen] = useState(false);
  const day = meals.filter((m) => m.date === date);
  const t = totals(day.flatMap((m) => m.items));
  return (
    <div className="card stack">
      <div className="row between"><h2>Food</h2><button className="btn primary" onClick={() => setOpen(true)}>Log food</button></div>
      {day.length === 0 ? <p className="muted small">Nothing logged{date === localToday() ? " yet" : ""}. Say it, snap a photo, or tap a usual.</p> : (
        <>
          {MEAL_SLOTS.map((slot) => {
            const list = day.filter((m) => m.slot === slot);
            if (!list.length) return null;
            return (
              <div key={slot} className="stack" style={{ gap: 4 }}>
                <div className="field-label">{SLOT_LABEL[slot]}</div>
                {list.map((m) => (
                  <div key={m.id} className="row between small meal-line">
                    <span>{m.items.map((i) => i.name).join(", ")}<span className="muted"> · {fmt(totals(m.items).kcal)} kcal</span></span>
                    <button className="btn ghost danger" aria-label="Remove meal" onClick={async () => {
                      if (!confirm("Remove this meal?")) return;
                      await api.deleteMeal(m.id!);
                      await reload();
                      api.targets().then(setTargets).catch(() => {});
                    }}>✕</button>
                  </div>
                ))}
              </div>
            );
          })}
          <p className="small"><b>{fmt(t.kcal)} kcal</b> · {fmt(t.proteinG)} g protein</p>
        </>
      )}
      <a className="small" href={`#/food/${date}`}>Targets and nutrients →</a>
      {open && <FoodSheet date={date} onClose={() => setOpen(false)} />}
    </div>
  );
}
