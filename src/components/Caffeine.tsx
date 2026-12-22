import { useState } from "react";
import { CAFFEINE_LIMIT_MG, DRINKS, caffeineDay, caffeineWeek, drinkItem, type Drink } from "../../shared/caffeine";
import { dayItems, slotFor } from "../../shared/food";
import { api } from "../lib/api";
import { useStore } from "../lib/store";

/** The caffeine meter on Today: today's mg against 200, the last seven days, and a one-tap drink log. */
export function CaffeineMeter({ today }: { today: string }) {
  const { meals } = useStore();
  const [open, setOpen] = useState(false);
  const d = caffeineDay(dayItems(meals, today));
  const week = caffeineWeek(meals, today);
  const max = Math.max(CAFFEINE_LIMIT_MG * 1.5, d.mg * 1.05);
  const pct = (v: number) => `${Math.min(100, (v / max) * 100)}%`;
  const wmax = Math.max(CAFFEINE_LIMIT_MG * 1.5, ...week.map((w) => w.mg));
  return (
    <div className={`caffeine${d.past ? " past" : ""}`}>
      <div className="food-bar" role="img" aria-label={`Caffeine: ${d.mg} of ${CAFFEINE_LIMIT_MG} mg today`}>
        <div className="row between small">
          <span>Caffeine</span>
          <span><b>{d.mg}</b> <span className="muted">/ {CAFFEINE_LIMIT_MG} mg</span></span>
        </div>
        <div className="food-track caffeine-track">
          <span className="food-fill caffeine-fill" style={{ width: pct(d.mg) }} />
          <span className="caffeine-limit" style={{ left: pct(CAFFEINE_LIMIT_MG) }} title={`${CAFFEINE_LIMIT_MG} mg`} />
        </div>
      </div>
      <div className="row between caffeine-foot">
        <p className="tiny muted caffeine-line">{d.line}</p>
        <button className="btn small ghost" onClick={() => setOpen(true)}>＋ Drink</button>
      </div>
      <div className="caffeine-week" aria-label="Caffeine, last 7 days">
        {week.map((w) => (
          <div key={w.date} className={`cw-day${w.mg > CAFFEINE_LIMIT_MG ? " past" : ""}${w.date === today ? " today" : ""}`} title={`${w.date}: ${w.mg} mg`}>
            <div className="cw-bar">
              <span className="cw-limit" style={{ bottom: `${(CAFFEINE_LIMIT_MG / wmax) * 100}%` }} />
              <span className="cw-fill" style={{ height: `${(w.mg / wmax) * 100}%` }} />
            </div>
            <span className="cw-label">{new Date(`${w.date}T12:00`).toLocaleDateString([], { weekday: "narrow" })}</span>
          </div>
        ))}
      </div>
      {open && <DrinkSheet date={today} onClose={() => setOpen(false)} />}
    </div>
  );
}

/** Pick drinks, adjust the caffeine if the café lists it, then save. Nothing is written until Save. */
export function DrinkSheet({ date, onClose }: { date: string; onClose: () => void }) {
  const { reload } = useStore();
  const [picked, setPicked] = useState<{ d: Drink; mg: number }[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const total = picked.reduce((s, p) => s + p.mg, 0);
  const save = async () => {
    setBusy(true); setErr("");
    try {
      await api.saveMeal({ date, slot: slotFor(new Date()), items: picked.map((p) => drinkItem(p.d, p.mg)), source: "tap" });
      await reload();
      onClose();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="backdrop" onClick={onClose}>
      <div className="sheet stack" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Log a drink">
        <div className="row between"><h2>Log a drink</h2><button className="btn ghost" onClick={onClose} aria-label="Close">✕</button></div>
        <div className="chips">
          {DRINKS.map((d) => (
            <button key={d.key} className="chip" onClick={() => setPicked([...picked, { d, mg: d.caffeineMg }])}>
              {d.name} · {d.amount}
            </button>
          ))}
        </div>
        <p className="tiny muted">Typical numbers. Café drinks vary a lot, so if the café lists the caffeine, change it below. For anything else, Log food reads it for you.</p>
        {picked.length > 0 && (
          <div className="stack" style={{ gap: 6 }}>
            {picked.map((p, i) => (
              <div key={i} className="row drink-row" style={{ gap: 8 }}>
                <span style={{ flex: 1 }} className="small">{p.d.name} <span className="muted">· {p.d.amount}</span></span>
                <label className="row small" style={{ gap: 4 }}>
                  <input type="number" inputMode="numeric" min={0} value={p.mg} style={{ width: 72 }} aria-label={`${p.d.name} caffeine mg`}
                    onChange={(e) => setPicked(picked.map((x, k) => (k === i ? { ...x, mg: Math.max(0, Number(e.target.value) || 0) } : x)))} />
                  <span className="muted">mg</span>
                </label>
                <button className="btn ghost" aria-label={`Remove ${p.d.name}`} onClick={() => setPicked(picked.filter((_, k) => k !== i))}>✕</button>
              </div>
            ))}
          </div>
        )}
        {err && <div className="notice warn small">{err}</div>}
        <button className="btn primary" disabled={busy || !picked.length} onClick={save}>
          {busy ? "Saving…" : picked.length ? `Save · ${total} mg caffeine` : "Pick a drink"}
        </button>
      </div>
    </div>
  );
}
