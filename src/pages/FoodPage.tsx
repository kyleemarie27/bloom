import { useState } from "react";
import { kgToLb } from "../../shared/units";
import { phaseFor } from "../../shared/cycle";
import { addDays, localToday, prettyDate } from "../../shared/dates";
import { dayItems, MEAL_SLOTS, nutrientRefs, phaseLean, SLOT_LABEL, totals, type NutrientRef, type Totals } from "../../shared/food";
import { foodLine } from "../../shared/targets";
import { FoodSheet, MacroBar, RangeBar, ReviewNotice, TodayLine, dayTitle } from "../components/Food";
import { CaffeineMeter } from "../components/Caffeine";
import { GAIN_GUIDE, type GainStatus } from "../../shared/pregnancyGain";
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
            {t.carbRangeG
              ? <RangeBar value={eaten.carbsG} low={t.carbRangeG[0]} high={t.carbRangeG[1]} label="Carbs" unit="g" />
              : <MacroBar value={eaten.carbsG} target={t.carbsG} label="Carbs" />}
            <MacroBar value={eaten.fatG} target={t.fatG} floor={t.fatFloorG} label="Fat" />
            <p className="small coach-line">{foodLine(t, eaten, new Date().getHours())}</p>
            <TodayLine t={t} at={row?.changedAt} />
            {mode !== "pregnancy" && <p className="tiny muted">{goalInfo?.headline}. {phaseLean(mode, phase, goalInfo?.firstCycleAfterLoss)}</p>}
          </>
        ) : past ? (
          <>
            <RangeBar value={eaten.kcal} low={past.kcal} high={past.kcal} label="Calories" />
            <MacroBar value={eaten.proteinG} target={past.proteinG} label="Protein" />
            <p className="tiny muted">That day's target: {fmt(past.kcal)} kcal ({past.mode}).</p>
          </>
        ) : (
          <p className="small muted">{date === today ? "Your calorie range shows after a weigh-in." : `${fmt(eaten.kcal)} kcal · ${fmt(eaten.proteinG)} g protein`}</p>
        )}
        {date === today && <CaffeineMeter today={today} />}
        {date === today && targets?.review && <ReviewNotice review={targets.review} onChange={setTargets} />}
      </div>

      <div className="card stack">
        <div className="row between"><h2>Meals</h2><button className="btn primary" onClick={() => setOpen(true)}>Log food</button></div>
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

      {t?.gain && <GainCard gain={t.gain} />}
      <Nutrients refs={refs} eaten={eaten} />

      {t && (
        <div className="card stack">
          <button className="row between linkish" onClick={() => setHow(!how)} aria-expanded={how}><h2 style={{ margin: 0 }}>How your target is built</h2><span>{how ? "–" : "+"}</span></button>
          {how && (
            <div className="stack small" style={{ gap: 4 }}>
              <span>Resting burn from {kgToLb(t.parts.leanKg)} lb lean mass{t.parts.leanEstimated ? (t.mode === "pregnancy" ? " (estimated from your weight; DEXA scans pause in pregnancy)" : " (estimated until a DEXA is loaded)") : " (your DEXA)"}: <b>{fmt(t.parts.restingKcal)}</b></span>
              <span>Activity, last 14 days, counted at 75%: <b>{fmt(t.parts.activityKcal)}</b></span>
              <span>Burn with digestion: <b>{fmt(t.parts.formulaBurnKcal)}</b></span>
              {t.parts.learnedKcal !== null && <span>What your food logs and weight trend say you burn: <b>{fmt(t.parts.learnedKcal)}</b> (counted at {Math.round(t.parts.learnedWeight * 100)}%)</span>}
              {t.parts.aiAdjustKcal !== 0 && <span>Weekly review: <b>{t.parts.aiAdjustKcal > 0 ? "+" : ""}{t.parts.aiAdjustKcal}</b></span>}
              <span>Steady burn for a typical day (moves at most 100 a week): <b>{fmt(t.parts.burnKcal)}</b></span>
              <span>Today so far, live: {fmt(t.parts.todayActivityKcal ?? 0)} kcal of movement (burned plus a typical amount for the hours left), so <b>{(t.parts.todayAdjustKcal ?? 0) >= 0 ? "+" : ""}{fmt(t.parts.todayAdjustKcal ?? 0)}</b></span>
              {t.parts.modeAdjustKcal !== 0 && <span>{t.mode === "deficit" ? "Small deficit" : `Pregnancy${t.parts.gainNudgeKcal ? ` (including ${t.parts.gainNudgeKcal > 0 ? "+" : ""}${t.parts.gainNudgeKcal} for weight gain)` : ""}`}: <b>{t.parts.modeAdjustKcal > 0 ? "+" : ""}{t.parts.modeAdjustKcal}</b></span>}
              <span>Floor (about 16 kcal per lb of lean mass, plus today's workouts): <b>{fmt(t.parts.floorKcal)}</b>. Never below this.</span>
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

/** Pregnancy: weight gain so far against the typical range for this week. */
function GainCard({ gain }: { gain: GainStatus }) {
  const [lo, hi] = gain.band;
  const max = Math.max(hi * 1.3, (gain.gainLb ?? 0) * 1.1, 5);
  const min = Math.min(0, gain.gainLb ?? 0) - 1;
  const pct = (v: number) => `${((v - min) / (max - min)) * 100}%`;
  return (
    <div className="card stack">
      <h2>Weight gain</h2>
      {gain.gainLb !== null && (
        <div className="food-track" role="img" aria-label={`Gained ${gain.gainLb} lb; typical range ${lo} to ${hi} lb`}>
          <span className="food-range" style={{ left: pct(lo), width: `calc(${pct(hi)} - ${pct(lo)})` }} />
          <span className="food-floor" style={{ left: pct(gain.gainLb), width: 4, opacity: 0.8 }} />
        </div>
      )}
      <p className="small">{gain.line}</p>
      <p className="tiny muted">
        From {gain.prePregnancyLb} lb before pregnancy
        {gain.bmi !== null ? ` (BMI ${gain.bmi}: the range for BMI ${GAIN_GUIDE[gain.bmiClass].label} is ${GAIN_GUIDE[gain.bmiClass].totalLb.join("–")} lb in total)` : ". Add your height in Settings → Goals for your own range; this uses the most common one"}.
        {" "}Bloom never sets a deficit in pregnancy.
      </p>
    </div>
  );
}

function Nutrients({ refs, eaten }: { refs: NutrientRef[]; eaten: Totals }) {
  return (
    <div className="card stack">
      <h2>Good to know today</h2>
      <p className="tiny muted">Typical daily amounts, not orders.</p>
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
