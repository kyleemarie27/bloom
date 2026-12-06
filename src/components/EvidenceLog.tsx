import { useState } from "react";
import { localToday, prettyDate } from "../../shared/dates";
import { api, type Evidence } from "../lib/api";
import { useStore } from "../lib/store";

const KIND: Record<string, string> = { note: "Note", event: "Event", analysis: "Analysis" };
const SOURCE: Record<string, string> = { manual: "you", "lab-import": "a lab import", ask: "Ask Bloom" };

/**
 * Everything the prediction reads beyond strips and check-ins: her notes, events and outside analyses.
 * Tucked in Settings, closed until she opens it; every entry can be corrected or removed, and the
 * prediction re-reads them after any change.
 */
export function EvidenceLog() {
  const { evidence, reload, refreshPrediction } = useStore();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState<{ date: string; text: string }>({ date: "", text: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const after = async () => {
    await reload();
    refreshPrediction();
  };
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setErr("");
    try {
      await fn();
      await after();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const edit = (e: Evidence) => {
    setEditing(e.id);
    setDraft({ date: e.date, text: e.text });
  };

  return (
    <div className="card stack" id="evidence">
      <button className="row between disclosure" onClick={() => setOpen(!open)} aria-expanded={open}>
        <h2>Evidence log</h2>
        <span className="cap">{evidence.length} {evidence.length === 1 ? "entry" : "entries"} · {open ? "close" : "open"}</span>
      </button>
      {open && (
        <>
          <p className="tiny muted">Notes, events and analyses the ovulation prediction reads alongside your strips and check-ins. Fix or remove anything that's wrong; the prediction updates after.</p>
          {evidence.length === 0 && <p className="small muted">Nothing here yet. Notes you add with + Add, or from Ask, show up here.</p>}
          <div className="ledger evidence">
            {evidence.map((e) => editing === e.id ? (
              <div key={e.id} className="stack" style={{ gap: 8, alignItems: "stretch" }}>
                <input type="date" value={draft.date} max={localToday()} onChange={(x) => setDraft({ ...draft, date: x.target.value })} aria-label="Date" />
                <textarea rows={4} value={draft.text} onChange={(x) => setDraft({ ...draft, text: x.target.value })} aria-label="Text" />
                <div className="row">
                  <button className="btn ghost" onClick={() => setEditing(null)}>Cancel</button>
                  <button className="btn primary" style={{ flex: 1 }} disabled={busy || !draft.text.trim()} onClick={() => run(async () => {
                    await api.updateEvidence(e.id, { date: draft.date, text: draft.text.trim() });
                    setEditing(null);
                  })}>{busy ? "Saving…" : "Save"}</button>
                </div>
              </div>
            ) : (
              <div key={e.id} className="evidence-row">
                <div className="row between" style={{ width: "100%" }}>
                  <span className="cap">{prettyDate(e.date)} · {KIND[e.kind] ?? e.kind} · from {SOURCE[e.source] ?? e.source}</span>
                  <span className="row" style={{ gap: 4 }}>
                    <button className="link-btn" onClick={() => edit(e)}>Edit</button>
                    <button className="link-btn" disabled={busy} onClick={() => confirm("Remove this from the evidence log?") && run(() => api.deleteEvidence(e.id))}>Remove</button>
                  </span>
                </div>
                <p className="small">{e.text}</p>
              </div>
            ))}
          </div>
          {err && <div className="notice warn small">{err}</div>}
        </>
      )}
    </div>
  );
}
