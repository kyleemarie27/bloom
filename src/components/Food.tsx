import { useEffect, useRef, useState } from "react";
import { addDays, localToday, prettyDate } from "../../shared/dates";
import {
  cleanMealItem, dayItems, itemFromFood, LOW_CONFIDENCE, MEAL_SLOTS, scaleItem, slotFor, SLOT_LABEL, topFoods, totals,
  type MealItem, type MealSlot,
} from "../../shared/food";
import { api, dictationError, resizeImage, type TargetsView } from "../lib/api";
import { CaffeineMeter } from "./Caffeine";
import { useStore } from "../lib/store";

const fmt = (v: number) => Math.round(v).toLocaleString("en-US");
const RECENT_MS = 36 * 3600_000;

/**
 * One meter for calories, protein, carbs, fat and caffeine, so they read the same way: the goal (or the top
 * of the range) always sits at 80% of the bar, and its marks stay visible over the fill. No red, ever: past
 * the goal the fill just keeps going, and the scale only stretches when it would run off the end.
 */
export function Meter({ value, low, high, label, unit, past = false, word = "goal" }: { value: number; low?: number; high: number; label: string; unit: string; past?: boolean; word?: "goal" | "limit" }) {
  const max = Math.max(high * 1.25, value * 1.02, 1);
  const pct = (v: number) => `${Math.min(100, (v / max) * 100)}%`;
  const range = low !== undefined && Math.round(low) !== Math.round(high);
  const goal = range ? `${fmt(low!)}–${fmt(high)}` : fmt(high);
  return (
    <div className="food-bar" role="img" aria-label={`${label}: ${fmt(value)} ${unit}, ${range ? `range ${fmt(low!)} to ${fmt(high)}` : `${word} ${fmt(high)}`}`}>
      <div className="row between small"><span>{label}</span><span><b>{fmt(value)}</b> <span className="muted">/ {goal} {unit}</span></span></div>
      <div className="food-track">
        {range && <span className="food-range" style={{ left: pct(low!), width: `calc(${pct(high)} - ${pct(low!)})` }} />}
        <span className={`food-fill${past ? " past" : ""}`} style={{ width: pct(value) }} />
        {range && <span className="food-mark" style={{ left: pct(low!) }} />}
        <span className="food-mark" style={{ left: pct(high) }} />
      </div>
    </div>
  );
}

export function RangeBar({ unit = "kcal", ...p }: { value: number; low: number; high: number; label: string; unit?: string }) {
  return <Meter {...p} unit={unit} />;
}

export function MacroBar({ value, target, label }: { value: number; target: number; label: string }) {
  return <Meter value={value} high={target} label={label} unit="g" />;
}

/** The weekly review: a small change already applied, or a bigger one waiting for one tap. */
export function ReviewNotice({ review, onChange }: { review: NonNullable<TargetsView["review"]>; onChange: (v: TargetsView) => void }) {
  const [busy, setBusy] = useState(false);
  if (review.status !== "pending" && !(review.status === "applied" && Date.now() - Date.parse(review.madeAt) < RECENT_MS)) return null;
  const act = async (fn: () => Promise<TargetsView>) => {
    setBusy(true);
    try {
      onChange(await fn());
    } finally {
      setBusy(false);
    }
  };
  const p = review.proposal;
  return (
    <div className="notice stack small" style={{ gap: 6 }}>
      <b>{review.status === "pending" ? `Weekly review suggests ${fmt(p.kcal)} kcal and ${p.proteinG} g protein` : `Weekly review: adjusted to ${fmt(p.kcal)} kcal`}</b>
      <span>{p.reasoning}</span>
      {review.clamped.length > 0 && <span className="tiny muted">Held to your limits: {review.clamped.join(", ")}.</span>}
      {review.status === "pending" && (
        <div className="row wrap">
          <button className="btn primary" disabled={busy} onClick={() => act(api.acceptReview)}>Use these</button>
          <button className="btn ghost" disabled={busy} onClick={() => act(api.dismissReview)}>Keep Bloom's numbers</button>
        </div>
      )}
    </div>
  );
}

/** Today: calories and protein so far against the day's targets, and one button to log. */
export function FoodCard() {
  const { goals, meals, targets, setTargets } = useStore();
  const [open, setOpen] = useState(false);
  const asked = useRef(false);
  // The weekly review runs in the background when it's due (weekly, after a DEXA, or a new mode).
  useEffect(() => {
    if (!targets?.reviewDue || asked.current) return;
    asked.current = true;
    api.reviewTargets().then(setTargets).catch(() => {});
  }, [targets?.reviewDue, setTargets]);
  if (!goals) return null; // main account only
  const today = localToday();
  const t = targets?.today?.inputs ?? null;
  const eaten = totals(dayItems(meals, today));
  const moved = targets?.today?.reason && Date.now() - Date.parse(targets.today.changedAt) < RECENT_MS ? targets.today.reason : null;
  return (
    <div className="card stack food-card">
      <div className="row between">
        <h2>Food today</h2>
        <button className="btn" onClick={() => setOpen(true)}>Log food</button>
      </div>
      {t ? (
        <>
          <RangeBar value={eaten.kcal} low={t.rangeLow} high={t.rangeHigh} label="Calories" />
          <MacroBar value={eaten.proteinG} target={t.proteinG} label="Protein" />
        </>
      ) : <p className="muted small">Your calorie range shows after a weigh-in.</p>}
      <CaffeineMeter today={today} />
      {t && <TodayLine t={t} at={targets?.today?.changedAt} />}
      {t?.gain && <p className="small">{t.gain.line}</p>}
      {moved && !(targets?.review && /weekly review/.test(moved)) && <p className="tiny muted">{moved}</p>}
      {targets?.review && <ReviewNotice review={targets.review} onChange={setTargets} />}
      <a className="tiny" href={`#/food/${today}`}>Today's food and nutrients →</a>
      {open && <FoodSheet date={today} onClose={() => setOpen(false)} />}
    </div>
  );
}

/** How today's movement is moving the target, and when it was last worked out. */
export function TodayLine({ t, at }: { t: NonNullable<TargetsView["today"]>["inputs"]; at?: string }) {
  const adj = t.parts.todayAdjustKcal ?? 0;
  const when = at ? new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : null;
  const line = adj < 20 ? "A typical day of movement so far."
    : `You've moved more than usual today: +${fmt(adj)} kcal.`;
  return <p className="tiny muted">{line}{when ? ` · updated ${when}` : ""}</p>;
}

type Tab = "say" | "snap" | "tap";

/**
 * Log food: say it, snap it, or tap it. Say and snap go to Claude and come back as editable rows;
 * nothing is saved until Save. A saved combo logs in one tap.
 */
export function FoodSheet({ date: initialDate, onClose }: { date: string; onClose: () => void }) {
  const { combos, foods, reload } = useStore();
  const [tab, setTab] = useState<Tab>("say");
  const [date, setDate] = useState(initialDate);
  const [slot, setSlot] = useState<MealSlot>(slotFor(new Date()));
  const [text, setText] = useState("");
  const [items, setItems] = useState<MealItem[] | null>(null);
  const [source, setSource] = useState<"say" | "snap" | "tap">("say");
  const [warnings, setWarnings] = useState<string[]>([]);
  const [combo, setCombo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [listening, setListening] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const today = localToday();

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setErr("");
    try {
      await fn();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const read = (body: { text?: string; mediaType?: string; data?: string }, from: "say" | "snap") => run(async () => {
    const r = await api.readMeal(body);
    if (!r.items.length) throw new Error("Bloom couldn't find any food in that. Try saying it another way.");
    setItems(r.items);
    setWarnings(r.warnings.filter((w) => !/demo mode/.test(w)));
    if (r.slot) setSlot(r.slot);
    setSource(from);
  });

  // The phone's own speech-to-text, where the browser has it; otherwise the keyboard's mic does the same.
  const Speech = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  const listen = () => {
    const rec = new Speech();
    rec.lang = "en-US";
    rec.interimResults = true;
    rec.onresult = (e: any) => setText(Array.from(e.results).map((r: any) => r[0].transcript).join(" "));
    rec.onend = () => setListening(false);
    rec.onerror = (e: any) => {
      setListening(false);
      const msg = dictationError(e.error);
      if (msg) setErr(msg);
    };
    setErr("");
    setListening(true);
    try {
      rec.start();
    } catch {
      setListening(false);
      setErr(dictationError("start"));
    }
  };

  const save = () => run(async () => {
    const list = (items ?? []).map(cleanMealItem).filter((i): i is MealItem => !!i);
    if (!list.length) throw new Error("Add at least one item.");
    await api.saveMeal({ date, slot, items: list, source, transcript: source === "say" ? text : null }, combo?.trim() || undefined);
    await reload();
    onClose();
  });

  return (
    <div className="backdrop" onClick={onClose}>
      <div className="sheet stack" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Log food">
        <div className="row between"><h2>{items ? "Check it over" : "Log food"}</h2><button className="btn ghost" onClick={onClose} aria-label="Close">✕</button></div>

        {!items ? (
          <>
            <div className="tabs" role="tablist">
              {(["say", "snap", "tap"] as Tab[]).map((t) => (
                <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{t === "say" ? "Say it" : t === "snap" ? "Snap it" : "Tap it"}</button>
              ))}
            </div>
            {tab === "say" && (
              <div className="stack">
                <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="two eggs, sourdough toast with butter, half an avocado" aria-label="What you ate" />
                <div className="row wrap">
                  {Speech && <button className="btn" disabled={listening} onClick={listen}>{listening ? "Listening…" : "🎙 Speak"}</button>}
                  <button className="btn primary" disabled={!text.trim() || busy} onClick={() => read({ text }, "say")}>{busy ? "Reading…" : "Read it"}</button>
                </div>
                {!Speech && <p className="tiny muted">Tap the mic on your keyboard to say it instead of typing.</p>}
              </div>
            )}
            {tab === "snap" && (
              <div className="stack">
                <p className="small muted">The photo isn't kept.</p>
                <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) run(async () => {
                    const url = await resizeImage(f, 1280, 0.8);
                    await read({ mediaType: "image/jpeg", data: url.split(",")[1] }, "snap");
                  });
                }} />
                <button className="btn primary" disabled={busy} onClick={() => fileRef.current?.click()}>{busy ? "Reading…" : "Take or choose a photo"}</button>
              </div>
            )}
            {tab === "tap" && (
              <div className="stack">
                {combos.length > 0 && (
                  <>
                    <div className="field-label">Your combos · one tap logs it</div>
                    <div className="stack" style={{ gap: 6 }}>
                      {combos.map((c) => (
                        <button key={c.id} className="food-pick" disabled={busy} onClick={() => run(async () => {
                          await api.logCombo(c.id!, date, slot);
                          await reload();
                          onClose();
                        })}>
                          <b>{c.name}</b><span className="muted small">{fmt(totals(c.items).kcal)} kcal · {fmt(totals(c.items).proteinG)} g protein</span>
                        </button>
                      ))}
                    </div>
                  </>
                )}
                <div className="field-label">Your most-logged foods</div>
                {foods.length === 0 ? <p className="small muted">Foods you log show up here.</p> : (
                  <div className="chips">
                    {topFoods(foods).map((f) => (
                      <button key={f.id} className="chip" onClick={() => { setItems([itemFromFood(f)]); setSource("tap"); }}>{f.name}</button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        ) : (
          <MealReview items={items} onItems={setItems} warnings={warnings} />
        )}

        <div className="chips">
          {MEAL_SLOTS.map((s) => <button key={s} className="chip" aria-pressed={slot === s} onClick={() => setSlot(s)}>{SLOT_LABEL[s]}</button>)}
        </div>
        <label className="row small" style={{ gap: 8 }}>
          <span className="muted">Date</span>
          <input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value || today)} style={{ width: "auto" }} />
        </label>
        {err && <div className="notice warn small">{err}</div>}
        {items && (
          <>
            {items.length > 0 && (
              <div className="stack" style={{ gap: 6 }}>
                <span className="field-label">Add from your foods</span>
                <div className="chips">
                  {topFoods(foods, 8).map((f) => <button key={f.id} className="chip add-chip" onClick={() => setItems([...items, itemFromFood(f)])}>＋ {f.name}</button>)}
                </div>
              </div>
            )}
            <label className="row small" style={{ gap: 8 }}>
              <input type="checkbox" checked={combo !== null} onChange={(e) => setCombo(e.target.checked ? `Usual ${SLOT_LABEL[slot].toLowerCase()}` : null)} style={{ width: 20, height: 20 }} />
              <span>Save as a combo</span>
              {combo !== null && <input type="text" value={combo} onChange={(e) => setCombo(e.target.value)} aria-label="Combo name" style={{ flex: 1 }} />}
            </label>
            <div className="row wrap">
              <button className="btn ghost" onClick={() => setItems(null)}>Back</button>
              <button className="btn primary" style={{ flex: 1 }} disabled={busy || !items.length} onClick={save}>{busy ? "Saving…" : `Save ${fmt(totals(items).kcal)} kcal`}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** Editable rows: name, amount and numbers, with Claude's one question under anything it was unsure of. */
export function MealReview({ items, onItems, warnings }: { items: MealItem[]; onItems: (i: MealItem[]) => void; warnings: string[] }) {
  const set = (i: number, patch: Partial<MealItem>) => onItems(items.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  const num = (v: string) => Math.max(0, Number(v) || 0);
  const t = totals(items);
  return (
    <div className="stack" style={{ gap: 10 }}>
      {warnings.length > 0 && <div className="notice small">{warnings.join(" ")}</div>}
      {items.map((it, i) => (
        <div key={i} className={`meal-row${it.confidence !== null && it.confidence < LOW_CONFIDENCE ? " unsure" : ""}`}>
          <div className="row" style={{ gap: 6 }}>
            <input type="text" value={it.name} onChange={(e) => set(i, { name: e.target.value })} aria-label="Food" style={{ flex: 2 }} />
            <input type="text" value={it.amount ?? ""} onChange={(e) => set(i, { amount: e.target.value })} aria-label="Amount" placeholder="amount" style={{ flex: 1 }} />
            <button className="btn ghost" aria-label={`Remove ${it.name}`} onClick={() => onItems(items.filter((_, k) => k !== i))}>✕</button>
          </div>
          {it.question && <div className="tiny meal-q">{it.question}</div>}
          <div className="meal-nums">
            {([["kcal", "kcal"], ["proteinG", "protein g"], ["carbsG", "carbs g"], ["fatG", "fat g"]] as const).map(([k, label]) => (
              <label key={k}><input type="number" inputMode="decimal" min={0} value={it[k]} onChange={(e) => set(i, { [k]: num(e.target.value) })} /><span>{label}</span></label>
            ))}
            <label><input type="number" inputMode="numeric" min={0} value={it.micros.caffeineMg ?? 0} onChange={(e) => set(i, { micros: { ...it.micros, caffeineMg: num(e.target.value) } })} /><span>caffeine mg</span></label>
            <span className="row" style={{ gap: 4 }}>
              <button className="chip" onClick={() => onItems(items.map((x, k) => (k === i ? scaleItem(x, 0.5) : x)))} aria-label="Half">½×</button>
              <button className="chip" onClick={() => onItems(items.map((x, k) => (k === i ? scaleItem(x, 2) : x)))} aria-label="Double">2×</button>
            </span>
          </div>
        </div>
      ))}
      <p className="small"><b>{fmt(t.kcal)} kcal</b> · {fmt(t.proteinG)} g protein · {fmt(t.carbsG)} g carbs · {fmt(t.fatG)} g fat{t.micros.caffeineMg > 0 ? ` · ${fmt(t.micros.caffeineMg)} mg caffeine` : ""}</p>
    </div>
  );
}

export const prevDay = (d: string) => addDays(d, -1);
export const dayTitle = (d: string) => (d === localToday() ? "Today" : prettyDate(d, true));
