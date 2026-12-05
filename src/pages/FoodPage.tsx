import { useState } from "react";
import { phaseFor } from "../../shared/cycle";
import { addDays, localToday, prettyDate } from "../../shared/dates";
import { dayItems, MEAL_SLOTS, nutrientRefs, phaseLean, SLOT_LABEL, totals, type NutrientRef, type Totals } from "../../shared/food";
import { foodLine } from "../../shared/targets";
import { FoodSheet, MacroBar, RangeBar, ReviewNotice, dayTitle } from "../components/Food";
import { api } from "../lib/api";
import { useStore } from "../lib/store";

const fmt = (v: number) => Math.round(v).toLocaleString("en-US");

/**
 * Food for one day: calories against the mode's range, protein, carbs and fat against their targets,
 * one line from the coach, the goal-1 nutrients, and the meals. Older days use that day's saved target.
 */
export function FoodPage({ date: arg }: { date?: string }) {
  const { goals, meals, targets, setTargets, goalInfo, model, settings, reload } = useStore();
  const today = localToday();
  const date = arg && /^\d{4}-\d{2}-\d{2}$/.test(arg) && arg <= today ? arg : today;
  const [open, setOpen] = useState(false);
  const [how, setHow] = useState(false);
  if (!goals) return <p className="muted">Food is on the main account only.</p>;
  const dayMeals = meals.filter((m) => m.date === date);
  const eaten = totals(dayItems(meals, date));
  const row = date === today ? targets?.today : null;
  const t = row?.inputs ?? null;
  const past = date !== today ? targets?.history.find((h) => h.date === date) : null;
  const mode = goalInfo?.weightMode ?? "maintenance";
  const phase = goalInfo?.phase ?? phaseFor(date, model).phase;
  const refs = nutrientRefs(mode, phase, settings.waitList);

  return (
    <div className="stack">
      <div className="row between">
        <a className="btn ghost" href={`#/food/${addDays(date, -1)}`} aria-label="Previous day">‹</a>
        <h1 style={{ margin: 0 }}>{dayTitle(date)}</h1>
        {date < today ? <a className="btn ghost" href={`#/food/${addDays(date, 1)}`} aria-label="Next day">›</a> : <span style={{ width: 44 }} />}
      </div>

      <div className="card stack">
        {t ? (
          <>
            <RangeBar value={eaten.kcal} low={t.rangeLow} high={t.rangeHigh} label="Calories" />
            <MacroBar value={eaten.proteinG} target={t.proteinG} floor={t.proteinFloorG} label="Protein" />
            <MacroBar value={eaten.carbsG} target={t.carbsG} label="Carbs" />
            <MacroBar value={eaten.fatG} target={t.fatG} floor={t.fatFloorG} label="Fat" />
            <p className="small coach-line">{foodLine(t, eaten, new Date().getHours())}</p>
            <p className="tiny muted">{goalInfo?.headline}. {phaseLean(mode, phase, goalInfo?.firstCycleAfterLoss)}</p>
          </>
        ) : past ? (
          <>
            <RangeBar value={eaten.kcal} low={past.kcal} high={past.kcal} label="Calories" />
            <MacroBar value={eaten.proteinG} target={past.proteinG} label="Protein" />
            <p className="tiny muted">That day's target: {fmt(past.kcal)} kcal ({past.mode}).</p>
          </>
        ) : (
          <p className="small muted">{date === today ? "Log your weight once and Bloom sets a calorie range from it." : `${fmt(eaten.kcal)} kcal · ${fmt(eaten.proteinG)} g protein`}</p>
        )}
        {date === today && targets?.review && <ReviewNotice review={targets.review} onChange={setTargets} />}
      </div>

      <div className="card stack">
        <div className="row between"><h2>Meals</h2><button className="btn primary" onClick={() => setOpen(true)}>Log food</button></div>
        {dayMeals.length === 0 && <p className="muted small">Nothing logged{date === today ? " yet" : ""}.</p>}
        {MEAL_SLOTS.map((slot) => {
          const list = dayMeals.filter((m) => m.slot === slot);
          if (!list.length) return null;
          return (
            <div key={slot} className="stack" style={{ gap: 4 }}>
              <div className="field-label">{SLOT_LABEL[slot]}</div>
              {list.map((m) => (
                <div key={m.id} className="row between small meal-line">
                  <span>{m.items.map((i) => `${i.name}${i.amount ? ` (${i.amount})` : ""}`).join(", ")}<span className="muted"> · {fmt(totals(m.items).kcal)} kcal, {fmt(totals(m.items).proteinG)} g protein</span></span>
                  <button className="btn ghost danger" onClick={async () => {
                    if (!confirm("Remove this meal?")) return;
                    await api.deleteMeal(m.id!);
                    await reload();
                    api.targets().then(setTargets).catch(() => {});
                  }}>Remove</button>
                </div>
              ))}
            </div>
          );
        })}
      </div>

      <Nutrients refs={refs} eaten={eaten} />

      {t && (
        <div className="card stack">
          <button className="row between linkish" onClick={() => setHow(!how)} aria-expanded={how}><h2 style={{ margin: 0 }}>How your target is built</h2><span>{how ? "–" : "+"}</span></button>
          {how && (
            <div className="stack small" style={{ gap: 4 }}>
              <span>Resting burn from {t.parts.leanKg} kg lean mass{t.parts.leanEstimated ? " (estimated until a DEXA is loaded)" : " (your DEXA)"}: <b>{fmt(t.parts.restingKcal)}</b></span>
              <span>Activity, last 14 days, counted at 75%: <b>{fmt(t.parts.activityKcal)}</b></span>
              <span>Burn with digestion: <b>{fmt(t.parts.formulaBurnKcal)}</b></span>
              {t.parts.learnedKcal !== null && <span>What your food logs and weight trend say you burn: <b>{fmt(t.parts.learnedKcal)}</b> (counted at {Math.round(t.parts.learnedWeight * 100)}%)</span>}
              {t.parts.aiAdjustKcal !== 0 && <span>Weekly review: <b>{t.parts.aiAdjustKcal > 0 ? "+" : ""}{t.parts.aiAdjustKcal}</b></span>}
              <span>Burn estimate (moves at most 100 a week): <b>{fmt(t.parts.burnKcal)}</b></span>
              {t.parts.modeAdjustKcal !== 0 && <span>{t.mode === "deficit" ? "Small deficit" : "Pregnancy"}: <b>{t.parts.modeAdjustKcal > 0 ? "+" : ""}{t.parts.modeAdjustKcal}</b></span>}
              <span>Floor (35 kcal per kg lean, plus today's workouts): <b>{fmt(t.parts.floorKcal)}</b>. Never below this.</span>
              <span className="tiny muted">{row?.reason}</span>
              <TargetHistory />
            </div>
          )}
        </div>
      )}
      {open && <FoodSheet date={date} onClose={() => setOpen(false)} />}
    </div>
  );
}

function Nutrients({ refs, eaten }: { refs: NutrientRef[]; eaten: Totals }) {
  return (
    <div className="card stack">
      <h2>Good to know today</h2>
      <p className="tiny muted">Typical daily amounts for where you are, not orders. Unknown means no item had a number for it.</p>
      {refs.map((r) => {
        const known = r.key === "fiberG" || eaten.known.includes(r.key);
        const v = r.key === "fiberG" ? eaten.fiberG : eaten.micros[r.key];
        const pct = r.amount ? Math.min(100, (v / r.amount) * 100) : v > 0 ? 100 : 0;
        return (
          <div key={r.key} className="nutrient">
            <div className="row between small">
              <span>{r.label}</span>
              <span>{known ? <><b>{fmt(v)}</b> <span className="muted">{r.kind === "limit" ? (r.amount === 0 ? `${r.unit} · none today` : `/ up to ${fmt(r.amount)} ${r.unit}`) : `/ about ${fmt(r.amount)} ${r.unit}`}</span></> : <span className="muted">unknown</span>}</span>
            </div>
            {r.kind === "reach" && <div className="food-track thin"><span className="food-fill soft" style={{ width: `${known ? pct : 0}%` }} /></div>}
            <span className="tiny muted">{r.note}</span>
          </div>
        );
      })}
    </div>
  );
}

/** The last few times the target moved, with why. */
function TargetHistory() {
  const { targets } = useStore();
  const changes = (targets?.history ?? []).filter((h, i, a) => i === 0 || h.kcal !== a[i - 1].kcal).slice(-6).reverse();
  if (changes.length < 2) return null;
  return (
    <div className="stack" style={{ gap: 2, marginTop: 6 }}>
      <span className="field-label">Recent changes</span>
      {changes.map((h) => <span key={h.date} className="tiny">{prettyDate(h.date)}: {fmt(h.kcal)} kcal{h.reason ? ` · ${h.reason}` : ""}</span>)}
    </div>
  );
}
