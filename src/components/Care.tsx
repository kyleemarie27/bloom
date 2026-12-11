import { useState } from "react";
import { CARE_ROLES, callsToMake, prettyPhone, roleIcon, roleLabel, telHref, type CareContact, type CareRole } from "../../shared/care";
import type { Pregnancy } from "../../shared/types";
import { useCare } from "../lib/care";

const fmt = (d: string) => new Date(d + "T12:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" });

/**
 * Calls to make: visits and tests whose booking window is open or opens within three weeks and that
 * aren't booked yet (shared/care.ts → callsToMake). Both of you see the same list; booking on What's
 * coming clears a call. `compact` is the Today version: the first two, and nothing when there are none.
 */
export function CallsCard({ preg, today, compact = false }: { preg: Pregnancy; today: string; compact?: boolean }) {
  const { contacts } = useCare();
  const calls = callsToMake(preg, contacts, today);
  if (compact && calls.length === 0) return null;
  const shown = compact ? calls.slice(0, 2) : calls;
  return (
    <section className="card stack calls" aria-label="Calls to make">
      <div className="row between" style={{ alignItems: "baseline" }}>
        <h3 className="card-h">Calls to make</h3>
        {compact && <a className="cap-link" href="#/doctor">Care team ›</a>}
      </div>
      {calls.length === 0 && <p className="small muted" style={{ margin: 0 }}>Nothing to book right now. Calls show up here three weeks before a visit or test window opens.</p>}
      {shown.map((c) => {
        const tel = telHref(c.contact?.phone);
        return (
          <div key={c.id} className="call-row">
            <div className="stack" style={{ gap: 2, flex: 1, minWidth: 0 }}>
              <b>{c.title}</b>
              <span className="tiny muted">
                {c.when === "now" ? `Open now · until ${fmt(c.item.to)}` : `Window ${fmt(c.item.from)} – ${fmt(c.item.to)} · opens in ${c.item.days} ${c.item.days === 1 ? "day" : "days"}`}
              </span>
            </div>
            <div className="call-acts">
              {tel
                ? <a className="btn small primary" href={tel} aria-label={`Call ${c.contact!.name}`}>📞 Call</a>
                : <a className="btn small ghost" href="#/doctor">Add a number</a>}
              <a className="btn small ghost" href={`#/weeks/book/${c.id}`}>Booked it</a>
            </div>
          </div>
        );
      })}
      {compact && calls.length > shown.length && <a className="tiny" href="#/doctor">{calls.length - shown.length} more ›</a>}
    </section>
  );
}

const EMPTY: CareContact = { name: "", role: "ob", practice: null, phone: null, email: null, portalUrl: null, notes: null };

/** The care team: tap to call, email or open the portal. Either of you can add or change a contact. */
export function CareTeam() {
  const { contacts, loaded, save, remove } = useCare();
  const [editing, setEditing] = useState<CareContact | null>(null);
  const order = (r: CareRole) => CARE_ROLES.findIndex((x) => x.id === r);
  const list = [...contacts].sort((a, b) => order(a.role) - order(b.role));

  return (
    <section className="card stack care-team" aria-label="Care team">
      <div className="row between">
        <div className="section-title"><span className="ico" aria-hidden>👥</span>Care team</div>
        {!editing && <button className="btn ghost small" onClick={() => setEditing({ ...EMPTY, role: contacts.some((c) => c.role === "ob") ? "office" : "ob" })}>+ Add</button>}
      </div>
      {loaded && list.length === 0 && !editing && (
        <p className="small muted">Add your OB or midwife and the front desk number. Then either of you can call from here, and the calls to make know who to ring.</p>
      )}
      {list.map((c) => editing?.id === c.id ? null : (
        <div key={c.id} className="care-row">
          <span className="care-ico" aria-hidden>{roleIcon(c.role)}</span>
          <div className="stack" style={{ gap: 1, flex: 1, minWidth: 0 }}>
            <b>{c.name}</b>
            <span className="tiny muted">{[roleLabel(c.role), c.practice].filter(Boolean).join(" · ")}</span>
            {c.phone && <span className="tiny">{prettyPhone(c.phone)}</span>}
            {c.notes && <span className="tiny muted">{c.notes}</span>}
          </div>
          <div className="care-acts">
            {telHref(c.phone) && <a className="icon-btn" href={telHref(c.phone)!} aria-label={`Call ${c.name}`}>📞</a>}
            {c.email && <a className="icon-btn" href={`mailto:${c.email}`} aria-label={`Email ${c.name}`}>✉️</a>}
            {c.portalUrl && <a className="icon-btn" href={c.portalUrl} target="_blank" rel="noreferrer" aria-label={`Open ${c.name}'s portal`}>🔗</a>}
            <button className="icon-btn" onClick={() => setEditing(c)} aria-label={`Edit ${c.name}`}>✎</button>
          </div>
        </div>
      ))}
      {editing && (
        <ContactForm
          initial={editing}
          onCancel={() => setEditing(null)}
          onSave={async (c) => { await save(c); setEditing(null); }}
          onRemove={editing.id ? async () => { await remove(editing.id!); setEditing(null); } : undefined}
        />
      )}
    </section>
  );
}

function ContactForm({ initial, onSave, onCancel, onRemove }: {
  initial: CareContact; onSave: (c: CareContact) => Promise<void>; onCancel: () => void; onRemove?: () => Promise<void>;
}) {
  const [c, setC] = useState<CareContact>(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k: keyof CareContact) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setC({ ...c, [k]: e.target.value || null });
  const go = async (f: () => Promise<void>) => {
    setBusy(true); setErr("");
    try { await f(); } catch (e) { setErr(e instanceof Error ? e.message : "That didn't save. Try again?"); } finally { setBusy(false); }
  };
  return (
    <div className="stack add-box care-form">
      <label><div className="field-label">Who</div>
        <select value={c.role} onChange={set("role")}>{CARE_ROLES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}</select>
      </label>
      <label><div className="field-label">Name</div><input type="text" value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} placeholder="Dr. Lee, or Front desk" /></label>
      <label><div className="field-label">Practice</div><input type="text" value={c.practice ?? ""} onChange={set("practice")} placeholder="Practice or hospital" /></label>
      <div className="grid2">
        <label><div className="field-label">Phone</div><input type="tel" inputMode="tel" value={c.phone ?? ""} onChange={set("phone")} /></label>
        <label><div className="field-label">Email</div><input type="email" value={c.email ?? ""} onChange={set("email")} /></label>
      </div>
      <label><div className="field-label">Patient portal</div><input type="url" value={c.portalUrl ?? ""} onChange={set("portalUrl")} placeholder="mychart…" /></label>
      <label><div className="field-label">Notes</div><input type="text" value={c.notes ?? ""} onChange={set("notes")} placeholder="Hours, who to ask for, fax…" /></label>
      {err && <p className="small">{err}</p>}
      <div className="row" style={{ gap: 8 }}>
        <button className="btn primary" disabled={busy || !c.name.trim()} onClick={() => go(() => onSave({ ...c, name: c.name.trim() }))}>Save</button>
        <button className="btn ghost" disabled={busy} onClick={onCancel}>Cancel</button>
        {onRemove && <button className="btn ghost danger" style={{ marginLeft: "auto" }} disabled={busy} onClick={() => go(onRemove)}>Remove</button>}
      </div>
    </div>
  );
}
