import { useEffect, useRef, useState } from "react";
import { localToday } from "../../shared/dates";
import { cleanDayEntry, type DayEntry, type DayFields } from "../../shared/dayEntry";
import { MEAL_SLOTS, SLOT_LABEL, totals, type MealItem } from "../../shared/food";
import { normTag, tagAmount, tagChoices, tagDef, topTags, type Tag } from "../../shared/tags";
import { WORKOUT_TYPES } from "../../shared/workouts";
import { api, dictationError } from "../lib/api";
import { useStore } from "../lib/store";
import { FoodSheet, MealReview } from "./Food";
import { QuickLog } from "./QuickLog";

const fmt = (v: number) => Math.round(v).toLocaleString("en-US");
const timeOf = (iso?: string | null) => (iso ? new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "");

/**
 * The phone's own speech-to-text, kept running until she taps stop. Null where the browser has none.
 * Each tap starts a fresh recognizer and drops the last one: on iPhone a finished recognizer can't be
 * restarted, and one that never reported its end would otherwise leave the button stuck.
 */
function useDictation(onText: (t: string) => void, onError: (msg: string) => void, onQuiet: () => void) {
  const Speech = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  const [on, setOn] = useState(false);
  const rec = useRef<any>(null);
  const base = useRef("");
  const heard = useRef(false);
  useEffect(() => () => rec.current?.abort?.(), []);
  if (!Speech) return null;
  return {
    on,
    toggle: (current: string) => {
      if (on && rec.current) return rec.current.stop();
      if (rec.current) {
        const old = rec.current;
        old.onresult = old.onend = old.onerror = null;
        try { old.abort(); } catch { /* already finished */ }
        rec.current = null;
      }
      const r = new Speech();
      r.lang = "en-US";
      r.continuous = true;
      r.interimResults = true;
      base.current = current ? `${current.trim()} ` : "";
      heard.current = false;
      r.onresult = (e: any) => {
        heard.current = true;
        onText(base.current + Array.from(e.results).map((x: any) => x[0].transcript).join(" "));
      };
      r.onend = () => {
        if (rec.current === r) rec.current = null;
        setOn(false);
        if (!heard.current) onQuiet();
      };
      r.onerror = (e: any) => {
        setOn(false);
        const msg = dictationError(e.error);
        if (msg) onError(msg);
      };
      rec.current = r;
      setOn(true);
      try {
        r.start();
      } catch {
        rec.current = null;
        setOn(false);
        onError(dictationError("start"));
      }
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
  const mic = useDictation(setText, (msg) => {
    setErr(msg);
    setWriting(true);
  }, () => setHint("Didn't catch anything. Tap the mic to try again, or type."));
  const [hint, setHint] = useState("");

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

  const [writing, setWriting] = useState(false);
  // The box and its button show from the first tap, so there's always somewhere for the words to
  // land and a way to send them, even if the phone's recognizer comes back empty.
  const talk = () => {
    setErr("");
    setHint("");
    setDone("");
    setWriting(true);
    if (mic) mic.toggle(text);
  };

  return (
    <section className="story">
      <div className={`speak${mic?.on ? " on" : ""}`}>
        <div className="rings">
          <i /><i />
          <button className="bigseal" onClick={talk} aria-label={mic?.on ? "Stop listening" : mic ? "Talk about your day" : "Write about your day"}>
            {mic?.on
              ? <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden><rect x="7" y="7" width="10" height="10" rx="1.5" /></svg>
              : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" aria-hidden><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" /></svg>}
          </button>
        </div>
        <p>{mic?.on ? "Listening… tap to stop" : "Tell me about your day"}</p>
        {!writing && !text && mic && <button className="link-btn" onClick={() => setWriting(true)}>or write it</button>}
      </div>
      {(writing || text || !mic) && (
        <div className="stack" style={{ gap: 10, marginTop: 10 }}>
          <textarea className="story-text" rows={4} value={text} onChange={(e) => setText(e.target.value)} aria-label="Your day"
            placeholder="e.g. Yoga at 7, eggs for breakfast, a stressful afternoon, wine with dinner…" />
          <button className="btn primary" disabled={!text.trim() || busy || mic?.on} onClick={read}>{busy ? "Reading…" : "Sort it into my day"}</button>
          <p className="tiny muted">Food, tags, movement and how you felt. You check every row before anything saves.</p>
        </div>
      )}
      {err && <div className="notice warn small">{err}</div>}
      {hint && !text && <p className="tiny muted center">{hint}</p>}
      {done && <div className="notice small">{done}</div>}
      {entry && (
        <StoryReview entry={entry} onChange={setEntry} onClose={() => setEntry(null)} onSaved={async (msg) => {
          setEntry(null);
          setText("");
          setWriting(false);
          setDone(msg);
          await reload();
        }} />
      )}
    </section>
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

/** Calming things wear forest green; everything else wears claret. */
const CALM = new Set(["Meditation", "Journaling", "Therapy", "Magnesium", "Beam", "Melatonin"]);
/** Not offered while pregnant: they aren't things to track toward then. */
const NOT_IN_PREGNANCY = new Set(["Alcohol", "Sauna"]);
const HINT: Record<string, string> = { Stress: "stressful event", "Time in nature": "outside", "Sunrise/sunset": "the light", Presentation: "or interview", Social: "people", Beam: "evening", Journaling: "pages", "Late meal": "after nine", Travel: "flight", Sick: "unwell", "Caffeine late": "after two", "Sun outside": "daylight", "Screens late": "in bed", Therapy: "session", Melatonin: "night" };

/** Tags as apothecary labels: tap to add, − / + for amounts, her most-used first. */
export function TagsCard({ date, pregnant = false, headless = false }: { date: string; pregnant?: boolean; headless?: boolean }) {
  const { tags, addTag, removeTag } = useStore();
  const [own, setOwn] = useState("");
  const [more, setMore] = useState(false);
  const [adding, setAdding] = useState(false);
  const [err, setErr] = useState("");
  const today = localToday();
  const logged = tags.filter((t) => t.date === date);
  const choices = tagChoices(tags, today).filter((c) => !pregnant || !NOT_IN_PREGNANCY.has(c.name));
  // Anything already logged today stays on the shelf, even if it's not in the first nine.
  const firstNine = choices.slice(0, 9);
  const shelf = more ? choices : [...firstNine, ...choices.slice(9).filter((c) => logged.some((t) => t.name === c.name))];
  const extra = logged.filter((t) => !choices.some((c) => c.name === t.name)).map((t) => ({ name: t.name, emoji: "", group: "Body" } as const));
  const run = (fn: () => Promise<void>) => fn().catch((e) => setErr((e as Error).message));
  const add = (name: string) => {
    const def = tagDef(name);
    return run(() => addTag({ date, name, amount: def?.unit ? def.step ?? null : null, at: date === today ? new Date().toISOString() : null }));
  };
  const step = (t: Tag, dir: 1 | -1) => {
    const s = tagDef(t.name)?.step ?? 1;
    const next = (t.amount ?? 0) + dir * s;
    return next <= 0 ? run(() => removeTag(t.id!)) : run(() => addTag({ ...t, amount: next }));
  };

  return (
    <section>
      {!headless && <div className="sechead"><h3>Tinctures <em>&amp;</em> habits</h3><span className="cap">tap to add</span></div>}
      <div className="labels">
        {[...shelf, ...extra].map((c, i) => {
          const t = logged.find((x) => x.name === c.name);
          const def = tagDef(c.name);
          const no = `No. ${String(i + 1).padStart(2, "0")}`;
          if (!t) {
            return (
              <button key={c.name} className="lbl" onClick={() => add(c.name)} aria-label={`Add ${c.name}`}>
                <div><span className="no">{no}</span><span className="nm">{c.name}</span><span className="un">{def?.unit ?? HINT[c.name] ?? "today"}</span></div>
              </button>
            );
          }
          return (
            <div key={c.name} className={`lbl on${CALM.has(c.name) ? " calm" : ""}`}>
              <div>
                <span className="no">{no}</span>
                {def?.unit && t.id ? (
                  <span className="amt">
                    <button aria-label={`Less ${c.name}`} onClick={() => step(t, -1)}>−</button>
                    {t.amount ?? 0}
                    <button aria-label={`More ${c.name}`} onClick={() => step(t, 1)}>+</button>
                  </span>
                ) : (
                  <button className="nm" style={{ background: "none", border: 0, color: "inherit", cursor: "pointer" }} aria-label={`Remove ${c.name}`} onClick={() => t.id && run(() => removeTag(t.id!))}>{c.name}</button>
                )}
                <span className="un">{def?.unit ? `${c.name} · ${def.unit}` : t.at ? timeOf(t.at) : "logged"}</span>
              </div>
            </div>
          );
        })}
        {adding ? (
          <form className="lbl add" onSubmit={(e) => { e.preventDefault(); if (own.trim()) { add(own); setOwn(""); setAdding(false); } }}>
            <div><input autoFocus type="text" value={own} onChange={(e) => setOwn(e.target.value)} placeholder="cold plunge" aria-label="Your own tag" style={{ width: "100%", textAlign: "center", fontSize: 14 }} onBlur={() => !own && setAdding(false)} /><span className="un">enter to add</span></div>
          </form>
        ) : (
          <button className="lbl add" onClick={() => setAdding(true)}><div><span className="nm">+</span><span className="un">your own</span></div></button>
        )}
      </div>
      {!more && choices.length > 9 && <button className="link-btn" style={{ marginTop: 10 }} onClick={() => setMore(true)}>More labels ({choices.length - 9})</button>}
      {err && <div className="notice warn small">{err}</div>}
      <p className="tiny muted" style={{ marginTop: 8 }}>Tap a label again to take it off. Meditation comes in on its own from Oura and Apple Health.</p>
    </section>
  );
}

const SLOT_TIME: Record<string, string> = { breakfast: "08:00", lunch: "12:30", dinner: "19:00", snack: "15:30" };
const hm = (iso: string) => local24(iso).replace(/^0/, "");
const local24 = (iso: string) => { const d = new Date(iso); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };

/** The day as it happened: sleep, movement, meals and tags on one line of time. */
export function DayRecord({ date }: { date: string }) {
  const { meals, workouts, tags, wearable } = useStore();
  type Ev = { key: string; sort: string; time: string; title: string; sub: string; kind: "auto" | "tag" | "" ; href?: string };
  const evs: Ev[] = [];
  const night = wearable.find((w) => w.date === date);
  if (night?.sleepScore != null) evs.push({ key: "sleep", sort: "00:00", time: "night", title: `Slept, score ${night.sleepScore}`, sub: [night.hrv != null && `HRV ${Math.round(night.hrv)}`, night.rhr != null && `resting ${night.rhr} bpm`].filter(Boolean).join(" · "), kind: "auto" });
  for (const w of workouts.filter((x) => x.date === date)) {
    const t = w.startAt ? local24(w.startAt) : "06:00";
    const auto = /oura|health/.test(w.source);
    evs.push({ key: `w${w.id}`, sort: t, time: w.startAt ? hm(w.startAt) : "", title: `${(w.label ?? w.type).replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase())}${w.minutes ? `, ${w.minutes} min` : ""}`, sub: [auto && `from ${/oura/.test(w.source) ? "Oura" : "Apple Health"}`, w.kcal && `${w.kcal} kcal`].filter(Boolean).join(" · "), kind: auto ? "auto" : "" });
  }
  for (const m of meals.filter((x) => x.date === date)) {
    const tt = totals(m.items);
    evs.push({ key: `m${m.id}`, sort: SLOT_TIME[m.slot] ?? "12:00", time: SLOT_LABEL[m.slot].toLowerCase(), title: m.items.map((i) => i.name).join(", "), sub: `${fmt(tt.kcal)} kcal · ${fmt(tt.proteinG)} g protein${m.source === "snap" ? " · photo" : m.source === "say" || m.source === "voice" ? " · spoken" : ""}`, kind: "", href: `#/food/${date}` });
  }
  for (const t of tags.filter((x) => x.date === date)) {
    const auto = t.source === "oura" || t.source === "health";
    evs.push({ key: `t${t.id}`, sort: t.at ? local24(t.at) : "23:59", time: t.at ? hm(t.at) : "", title: `${t.name}${t.amount != null ? `, ${tagAmount(t)}` : ""}`, sub: auto ? `from ${t.source === "oura" ? "Oura" : "Apple Health"}` : "", kind: auto ? "auto" : "tag" });
  }
  evs.sort((a, b) => a.sort.localeCompare(b.sort));
  const eaten = totals(meals.filter((x) => x.date === date).flatMap((m) => m.items));

  return (
    <section>
      <div className="sechead"><h3>The <em>record</em></h3></div>
      <div style={{ marginBottom: 14 }}><QuickLog date={date} /></div>
      {evs.length === 0 ? <p className="note" style={{ marginTop: 0 }}>Nothing yet{date === localToday() ? " today" : ""}. Talk to the seal, tap a label, or log a meal.</p> : (
        <div className="timeline">
          {evs.map((e) => (
            <div key={e.key} className={`ev ${e.kind}`}>
              <time>{e.time}</time>
              {e.href ? <a href={e.href} style={{ color: "inherit", textDecoration: "none" }}><b>{e.title}</b></a> : <b>{e.title}</b>}
              {e.sub && <p>{e.sub}</p>}
            </div>
          ))}
        </div>
      )}
      {eaten.kcal > 0 && <p className="tiny muted" style={{ marginTop: 4 }}>{fmt(eaten.kcal)} kcal · {fmt(eaten.proteinG)} g protein so far · <a href={`#/food/${date}`}>targets and nutrients</a></p>}
      <p className="tiny muted"><span style={{ color: "var(--accent)" }}>●</span> came in on its own</p>
    </section>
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

/**
 * Habits on Today: her six most-used labels as one-tap chips for today (shared/tags.ts → topTags).
 * Tap to log; a counted one (water, say) goes up by its step and shows − to take one off; tap a
 * logged plain one to undo. The full shelf is on the Log page.
 */
export function HabitChips({ date, pregnant = false }: { date: string; pregnant?: boolean }) {
  const { tags, addTag, removeTag } = useStore();
  const [err, setErr] = useState("");
  const today = localToday();
  const names = topTags(tags, today, 6, pregnant ? NOT_IN_PREGNANCY : new Set());
  const run = (fn: () => Promise<void>) => fn().then(() => setErr("")).catch((e) => setErr((e as Error).message));
  return (
    <div className="habits">
      <div className="habits-head"><span className="field-label">Habits</span><a className="tiny muted" href={`#/day/${date}`}>All ›</a></div>
      <div className="chips">
        {names.map((name) => {
          const def = tagDef(name);
          const t = tags.find((x) => x.date === date && x.name === name);
          const stepBy = def?.step ?? 1;
          const tap = () => {
            if (!t) return run(() => addTag({ date, name, amount: def?.unit ? stepBy : null, at: date === today ? new Date().toISOString() : null }));
            if (def?.unit) return run(() => addTag({ ...t, amount: (t.amount ?? 0) + stepBy }));
            return run(() => removeTag(t.id!));
          };
          const less = () => t && ((t.amount ?? 0) - stepBy <= 0 ? run(() => removeTag(t.id!)) : run(() => addTag({ ...t, amount: (t.amount ?? 0) - stepBy })));
          return (
            <span key={name} className={`habit${t ? " on" : ""}`}>
              {t && def?.unit && <button className="habit-less" onClick={less} aria-label={`Less ${name}`}>−</button>}
              <button className="habit-tap" onClick={tap} aria-pressed={!!t} aria-label={t && def?.unit ? `More ${name}` : name}>
                {def?.emoji ? `${def.emoji} ` : ""}{name}{t && def?.unit ? ` ${t.amount ?? 0}` : t ? " ✓" : ""}
              </button>
            </span>
          );
        })}
      </div>
      {err && <p className="tiny">{err}</p>}
    </div>
  );
}
