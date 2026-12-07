import { useState } from "react";
import { kgToLb } from "../../shared/units";
import { cleanBodyScan, fatFreeLb, nextScanDue, scanDelta, type BodyScan, type ScanDelta } from "../../shared/body";
import { localToday, prettyDate } from "../../shared/dates";
import { LIMITS } from "../../shared/goals";
import { activePregnancy } from "../../shared/pregnancy";
import { api, fileToBase64 } from "../lib/api";
import { useStore } from "../lib/store";

const LB_PER_KG = 2.20462;

/** "−1.3", "+0.9", "no change". Lower body fat and higher lean mass are neither praised nor judged. */
const signed = (n: number | undefined, unit: string) => (n === undefined ? null : n === 0 ? "no change" : `${n > 0 ? "+" : "−"}${Math.abs(n)}${unit}`);

function DeltaLine({ d }: { d: ScanDelta | null }) {
  if (!d) return <span className="tiny muted">Your first scan: the next one shows the change.</span>;
  const parts = [
    d.bodyFatPct !== undefined && `body fat ${signed(d.bodyFatPct, " pts")}`,
    d.leanLb !== undefined && `lean ${signed(d.leanLb, " lb")}`,
    d.fatLb !== undefined && `fat ${signed(d.fatLb, " lb")}`,
    d.visceralLb !== undefined && `visceral ${signed(d.visceralLb, " lb")}`,
  ].filter(Boolean);
  return <span className="tiny muted">Since the last scan: {parts.join(" · ")}</span>;
}

/** Insights → Body composition: DEXA history, change since the last scan, and what lean mass sets. */
export function DexaCard() {
  const { scans, goals, goalInfo, settings, setSettings, reload } = useStore();
  const [adding, setAdding] = useState(false);
  if (!goals) return null;
  const pregnant = !!activePregnancy(settings);
  const sorted = [...scans].sort((a, b) => a.date.localeCompare(b.date));
  const latest = sorted.at(-1);
  const every = settings.dexaEveryMonths ?? 3;
  const due = nextScanDue(sorted, every, pregnant);
  const l = goalInfo?.limits;
  const ffm = latest ? fatFreeLb(latest) : null;

  return (
    <div className="card stack">
      <div className="row between wrap">
        <h2>Body composition</h2>
        <button className="btn" onClick={() => setAdding(true)}>＋ Add a DEXA scan</button>
      </div>
      {!latest ? (
        <p className="muted small">Add a BodySpec PDF (or any DEXA report) and Bloom sets your calorie floor and protein from your real lean mass instead of an estimate.</p>
      ) : (
        <>
          <div className="grid2">
            <div className="stat"><b>{latest.bodyFatPct ?? "—"}%</b><span>body fat</span></div>
            <div className="stat"><b>{latest.leanLb ?? "—"} lb</b><span>lean mass</span></div>
            <div className="stat"><b>{latest.fatLb ?? "—"} lb</b><span>fat mass</span></div>
            <div className="stat"><b>{latest.visceralLb ?? "—"} lb</b><span>visceral fat</span></div>
          </div>
          <DeltaLine d={scanDelta(latest, sorted.at(-2))} />
          {latest.boneZ !== null && (
            <p className="small">Bone density Z-score {latest.boneZ} ({latest.boneZ >= -2 ? "typical for your age" : "worth asking about"}).</p>
          )}
        </>
      )}

      {l && (
        <div className="notice small stack" style={{ gap: 4 }}>
          <b>What your lean mass sets</b>
          <span>
            {ffm !== null && !pregnant
              ? <>Fat-free mass {ffm} lb (lean plus bone) from your {prettyDate(latest!.date)} scan.</>
              : <>No DEXA yet, so lean mass is estimated at {Math.round(LIMITS.assumedBodyFat * 100)}% body fat: {kgToLb(l.leanKg ?? 0)} lb.</>}
          </span>
          {l.leanKg !== null && (
            <span>
              Calorie floor: about {Math.round(LIMITS.floorKcalPerKgLean / 2.20462)} kcal × {kgToLb(l.leanKg)} lb lean = about {l.calorieFloorKcal?.toLocaleString()} kcal, plus the day's workouts.
              Maintenance days aim near {Math.round(LIMITS.maintenanceKcalPerKgLean / 2.20462)} × {kgToLb(l.leanKg)} = {l.maintenanceAimKcal?.toLocaleString()}.
            </span>
          )}
          <span>Protein: at least {l.proteinFloorG} g, aiming for {l.proteinTargetG} g ({(LIMITS.proteinFloorGPerKg / 2.20462).toFixed(2)} and {(LIMITS.proteinTargetGPerKg / 2.20462).toFixed(2)} g per lb of your goal weight).</span>
        </div>
      )}

      <div className="row wrap small" style={{ gap: 8 }}>
        <span className="muted">Scan every</span>
        <select value={every} onChange={(e) => setSettings({ ...settings, dexaEveryMonths: Number(e.target.value) })} style={{ width: "auto" }}>
          {[0, 2, 3, 4, 6, 12].map((m) => <option key={m} value={m}>{m === 0 ? "no reminder" : `${m} months`}</option>)}
        </select>
        {pregnant ? <span className="muted">Paused during pregnancy.</span>
          : due && <span className={due <= localToday() ? "" : "muted"}>{due <= localToday() ? <b>Next scan is due</b> : `Next around ${prettyDate(due)}`}</span>}
      </div>

      {sorted.length > 0 && (
        <details>
          <summary className="small">All scans ({sorted.length})</summary>
          <table className="lab-table small" style={{ width: "100%", marginTop: 6 }}>
            <thead><tr><th>Date</th><th>Fat %</th><th>Lean</th><th>Fat</th><th /></tr></thead>
            <tbody>
              {[...sorted].reverse().map((s) => (
                <tr key={s.id}>
                  <td>{prettyDate(s.date)}{s.provider ? <span className="muted"> · {s.provider}</span> : null}</td>
                  <td>{s.bodyFatPct ?? "—"}</td><td>{s.leanLb ?? "—"}</td><td>{s.fatLb ?? "—"}</td>
                  <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                    {s.hasPdf && <a className="btn ghost" href={`/api/body/scan-pdf?id=${s.id}`} target="_blank" rel="noreferrer">PDF</a>}
                    <button className="btn ghost danger" onClick={async () => {
                      if (!confirm(`Delete the ${prettyDate(s.date)} scan?`)) return;
                      await api.deleteScan(s.id!);
                      await reload();
                    }}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
      {adding && <DexaSheet onClose={() => setAdding(false)} />}
    </div>
  );
}

const FIELDS: { key: keyof BodyScan; label: string; unit: string; step: string }[] = [
  { key: "bodyFatPct", label: "Body fat", unit: "%", step: "0.1" },
  { key: "totalLb", label: "Total mass", unit: "lb", step: "0.1" },
  { key: "fatLb", label: "Fat", unit: "lb", step: "0.1" },
  { key: "leanLb", label: "Lean (without bone)", unit: "lb", step: "0.1" },
  { key: "bmcLb", label: "Bone mineral content", unit: "lb", step: "0.01" },
  { key: "visceralLb", label: "Visceral fat (VAT)", unit: "lb", step: "0.01" },
  { key: "bmd", label: "Bone density", unit: "g/cm²", step: "0.001" },
  { key: "boneT", label: "Bone T-score", unit: "", step: "0.1" },
  { key: "boneZ", label: "Bone Z-score", unit: "", step: "0.1" },
];

const EMPTY = { date: localToday(), provider: "BodySpec" } as Partial<BodyScan>;

/** Read a report (or type it in), review every number, then save. Nothing is saved before the tap. */
function DexaSheet({ onClose }: { onClose: () => void }) {
  const { reload } = useStore();
  const [draft, setDraft] = useState<Partial<BodyScan> | null>(null);
  const [pdf, setPdf] = useState<string | null>(null);
  const [busy, setBusy] = useState<"" | "reading" | "saving">("");
  const [warnings, setWarnings] = useState<string[]>([]);
  const [err, setErr] = useState("");

  const read = async (f: File) => {
    setBusy("reading");
    setErr("");
    try {
      const data = await fileToBase64(f);
      const r = await api.readDexa({ fileName: f.name, mediaType: f.type || "application/pdf", data });
      if (!r.scan) throw new Error("Couldn't find body composition numbers in that file. You can type them in instead.");
      setDraft(r.scan);
      setWarnings(r.warnings.filter((w) => w !== "(demo mode)"));
      setPdf(f.type === "application/pdf" ? data : null);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy("");
    }
  };
  const save = async () => {
    const scan = cleanBodyScan(draft);
    if (!scan) return setErr("Add a date and at least body fat %, fat or lean mass.");
    setBusy("saving");
    try {
      await api.saveScan(scan, pdf);
      await reload();
      onClose();
    } catch (e) {
      setErr((e as Error).message);
      setBusy("");
    }
  };
  const num = (v: string) => (v === "" ? null : Number(v));

  return (
    <div className="backdrop" onClick={onClose}>
      <div className="sheet stack" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Add a DEXA scan">
        <div className="row between"><h2>Add a DEXA scan</h2><button className="btn ghost" onClick={onClose} aria-label="Close">✕</button></div>
        {!draft ? (
          <div className="stack">
            <label className="btn primary">
              {busy === "reading" ? <><span className="spin" /> Reading your report…</> : "Choose a BodySpec PDF or a photo"}
              <input type="file" accept="application/pdf,image/*" hidden disabled={!!busy} onChange={(e) => e.target.files?.[0] && read(e.target.files[0])} />
            </label>
            <button className="btn ghost" onClick={() => setDraft(EMPTY)}>Type it in instead</button>
            <p className="tiny muted">AI copies the numbers from the latest scan in the report. You check every one before anything is saved.</p>
          </div>
        ) : (
          <div className="stack">
            {pdf !== null && <div className="notice small">Read from your report. Check each number against it, then save.</div>}
            {warnings.map((w) => <div key={w} className="notice warn small">{w}</div>)}
            <div className="grid2">
              <label><div className="field-label">Scan date</div><input type="date" value={draft.date ?? ""} max={localToday()} onChange={(e) => setDraft({ ...draft, date: e.target.value })} /></label>
              <label><div className="field-label">Provider</div><input type="text" value={draft.provider ?? ""} onChange={(e) => setDraft({ ...draft, provider: e.target.value })} /></label>
              {FIELDS.map((f) => (
                <label key={f.key}>
                  <div className="field-label">{f.label}{f.unit && ` (${f.unit})`}</div>
                  <input type="number" step={f.step} value={(draft[f.key] as number | null | undefined) ?? ""} onChange={(e) => setDraft({ ...draft, [f.key]: num(e.target.value) })} />
                </label>
              ))}
            </div>
            {draft.regions && (
              <p className="tiny muted">
                Regions (fat %): {Object.entries(draft.regions).map(([k, v]) => `${k === "agRatio" ? "A/G ratio" : k} ${v}`).join(" · ")}
              </p>
            )}
            <button className="btn primary" disabled={!!busy} onClick={save}>{busy === "saving" ? "Saving…" : "Save scan"}</button>
          </div>
        )}
        {err && <div className="notice err small">{err}</div>}
      </div>
    </div>
  );
}
