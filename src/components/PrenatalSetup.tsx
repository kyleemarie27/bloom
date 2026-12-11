import { useRef, useState } from "react";
import { cleanMealItem, PRENATAL_COMBO, PRENATAL_COMBO_PM, prenatalParts, type MealItem } from "../../shared/food";
import { api, resizeImage } from "../lib/api";
import { useStore } from "../lib/store";
import { usePrenatalFood } from "../lib/prenatal";
import { localToday } from "../../shared/dates";

/** The nutrients a prenatal carries that Nourish counts, as editable fields. */
const FIELDS: { key: "folateMcg" | "cholineMg" | "ironMg" | "omega3Mg"; label: string }[] = [
  { key: "folateMcg", label: "folate mcg" },
  { key: "cholineMg", label: "choline mg" },
  { key: "ironMg", label: "iron mg" },
  { key: "omega3Mg", label: "DHA mg" },
];

/**
 * Tell Bloom what's in the prenatal: snap the Supplement Facts label (or type the product), check the
 * rows, save. Nothing is saved until "Save my prenatal" (CLAUDE.md rule 3). It's kept as a private
 * combo; tapping "Took my prenatal" then logs it as the day's prenatal entry.
 */
export function PrenatalSetup({ onClose, afterSave }: { onClose: () => void; afterSave?: (am: MealItem[], pm: MealItem[]) => Promise<void> }) {
  const { combos, reload } = useStore();
  const parts = prenatalParts(combos);
  // One row per product; `when` says which part of the day it's taken (most take it all at once).
  const [items, setItems] = useState<MealItem[]>(() => [...(parts.am?.items ?? []), ...(parts.pm?.items ?? [])]);
  const [when, setWhen] = useState<("am" | "pm")[]>(() => [...(parts.am?.items ?? []).map(() => "am" as const), ...(parts.pm?.items ?? []).map(() => "pm" as const)]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<"" | "read" | "save">("");
  const [err, setErr] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const read = async (body: { text?: string; mediaType?: string; data?: string }) => {
    setBusy("read");
    setErr("");
    try {
      const r = await api.readSupplement(body);
      if (!r.items.length) throw new Error("Bloom couldn't find a supplement in that. Try a closer photo of the Supplement Facts panel.");
      setItems((now) => [...now, ...r.items]);
      setWhen((now) => [...now, ...r.items.map(() => "am" as const)]);
      setWarnings(r.warnings.filter((w) => !/demo mode/.test(w)));
      setText("");
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy("");
    }
  };

  const save = async () => {
    setBusy("save");
    setErr("");
    try {
      const clean = (part: "am" | "pm") => items.filter((_, k) => (when[k] ?? "am") === part).map(cleanMealItem).filter((i): i is MealItem => !!i);
      let am = clean("am");
      let pm = clean("pm");
      if (!am.length && !pm.length) throw new Error("Add at least one product.");
      // All taken in the evening is still one routine, just one tap.
      if (!am.length) [am, pm] = [pm, []];
      await api.saveCombo({ name: PRENATAL_COMBO, slot: null, items: am, replace: true });
      if (pm.length) await api.saveCombo({ name: PRENATAL_COMBO_PM, slot: null, items: pm, replace: true });
      else if (parts.pm?.id) await api.deleteCombo(parts.pm.id);
      await afterSave?.(am, pm);
      await reload();
      onClose();
    } catch (e) {
      setErr((e as Error).message);
      setBusy("");
    }
  };

  const set = (i: number, patch: Partial<MealItem>) => setItems(items.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  const setMicro = (i: number, key: (typeof FIELDS)[number]["key"], v: string) =>
    set(i, { micros: { ...items[i].micros, [key]: Math.max(0, Number(v) || 0) } });

  return (
    <div className="backdrop" onClick={onClose}>
      <div className="sheet stack prenatal-setup" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Your prenatal">
        <div className="row between"><h2>Your prenatal</h2><button className="btn ghost" onClick={onClose} aria-label="Close">✕</button></div>
        <p className="small muted">Snap the Supplement Facts label, or type the product. Add each thing you take (a prenatal, DHA, choline…). Bloom reads it; you check it before it's saved. Split across the day? Mark each one morning or evening and you'll get a tap for each.</p>

        <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) resizeImage(f, 1600, 0.85).then((url) => read({ mediaType: "image/jpeg", data: url.split(",")[1] })).catch((x) => setErr((x as Error).message));
        }} />
        <button className="btn primary" disabled={!!busy} onClick={() => fileRef.current?.click()}>
          {busy === "read" ? <><span className="spin" /> Reading the label…</> : items.length ? "📷 Add another label" : "📷 Snap the label"}
        </button>
        <form className="row" onSubmit={(e) => { e.preventDefault(); if (text.trim()) read({ text: text.trim() }); }}>
          <input type="text" value={text} placeholder="Or type it, e.g. Ritual Essential Prenatal" onChange={(e) => setText(e.target.value)} aria-label="Product name" style={{ flex: 1, minWidth: 0 }} />
          <button className="btn" disabled={!text.trim() || !!busy}>Read</button>
        </form>

        {warnings.length > 0 && <div className="notice small">{warnings.join(" ")}</div>}
        {items.length > 0 && (
          <div className="stack" style={{ gap: 10 }}>
            <div className="field-label">Check it over · per daily serving</div>
            {items.map((it, i) => (
              <div key={i} className={`meal-row${it.confidence !== null && it.confidence < 0.6 ? " unsure" : ""}`}>
                <div className="row" style={{ gap: 6 }}>
                  <input type="text" value={it.name} onChange={(e) => set(i, { name: e.target.value })} aria-label="Product" style={{ flex: 2, minWidth: 0 }} />
                  <input type="text" value={it.amount ?? ""} onChange={(e) => set(i, { amount: e.target.value })} aria-label="Serving" placeholder="serving" style={{ flex: 1, minWidth: 0 }} />
                  <button className="btn ghost" aria-label={`Remove ${it.name}`} onClick={() => { setItems(items.filter((_, k) => k !== i)); setWhen(when.filter((_, k) => k !== i)); }}>✕</button>
                </div>
                {it.question && <div className="tiny meal-q">{it.question}</div>}
                <div className="tabs when-tabs" role="tablist" aria-label="When you take it">
                  {(["am", "pm"] as const).map((w) => (
                    <button key={w} role="tab" aria-selected={(when[i] ?? "am") === w} onClick={() => setWhen(items.map((_, k) => (k === i ? w : when[k] ?? "am")))}>{w === "am" ? "Morning" : "Evening"}</button>
                  ))}
                </div>
                <div className="meal-nums">
                  {FIELDS.map((f) => (
                    <label key={f.key}><input type="number" inputMode="decimal" min={0} value={it.micros[f.key] ?? 0} onChange={(e) => setMicro(i, f.key, e.target.value)} /><span>{f.label}</span></label>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
        {err && <div className="notice err small">{err}</div>}
        {items.length > 0 && (
          <button className="btn primary" disabled={!!busy} onClick={save}>{busy === "save" ? <span className="spin" /> : "Save my prenatal"}</button>
        )}
      </div>
    </div>
  );
}

/** The setup opened from anywhere (the + menu, Nourish): saving redoes today's ticked parts too. */
export function PrenatalSetupToday({ onClose }: { onClose: () => void }) {
  const { byDate } = useStore();
  const prenatalFood = usePrenatalFood();
  const today = localToday();
  return <PrenatalSetup onClose={onClose} afterSave={(am, pm) => prenatalFood.relog(today, byDate.get(today)?.preg, am, pm)} />;
}
