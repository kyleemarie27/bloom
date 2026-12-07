import { useEffect, useState } from "react";
import { api, type HealthKeyStatus } from "../lib/api";
import { useStore } from "../lib/store";
import { Fold } from "./Fold";

const when = (iso: string) => new Date(iso).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/**
 * Settings → Apple Health. A website can't read Apple Health, so an iPhone Shortcut sends her workouts
 * (Ladder's strength sessions included) once a day. The Shortcut uses an import key made here, shown once.
 */
export function HealthSettings() {
  const { goals } = useStore();
  const [status, setStatus] = useState<HealthKeyStatus | null>(null);
  const [key, setKey] = useState("");
  const [copied, setCopied] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (goals) api.healthKey().then((r) => setStatus(r.status)).catch(() => {});
  }, [!!goals]);
  if (!goals) return null; // main account only
  const url = `${location.origin}/api/body/health-import`;
  const copy = (what: string, text: string) => {
    navigator.clipboard?.writeText(text).then(() => {
      setCopied(what);
      setTimeout(() => setCopied(""), 1500);
    });
  };
  const make = async () => {
    if (status?.set && !confirm("Make a new key? The old one stops working, so you'll paste the new one into your Shortcut.")) return;
    setBusy(true);
    try {
      const r = await api.newHealthKey();
      setKey(r.key);
      setStatus(r.status);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Fold title="Apple Health" id="apple-health">
      <p className="muted small">
        Workouts saved to Apple Health (Ladder, your Watch, any app) can come into Bloom on their own. A website can't read
        Apple Health directly, so a Shortcut on your iPhone sends them once a day. If Oura or a quick log has the same session,
        Bloom keeps one.
      </p>
      {status?.set && !key && (
        <p className="small">
          {status.lastUsed
            ? <>Working. Last sent {when(status.lastUsed)}{status.lastCount !== null && status.lastCount !== undefined ? `, ${status.lastCount} workout${status.lastCount === 1 ? "" : "s"}` : ""}.</>
            : <>Key made {status.createdAt ? when(status.createdAt) : ""}. Nothing sent yet: run the Shortcut once to check it.</>}
        </p>
      )}
      {key && (
        <div className="notice stack" style={{ gap: 8 }}>
          <b className="small">Your import key (shown only now)</b>
          <code className="copy" style={{ wordBreak: "break-all" }}>{key}</code>
          <button className="btn" style={{ alignSelf: "flex-start" }} onClick={() => copy("key", `Bearer ${key}`)}>{copied === "key" ? "Copied ✓" : "Copy “Bearer …” for the Shortcut"}</button>
        </div>
      )}
      {(key || !status?.set) && (
        <div className="stack small">
          <b>Set up the Shortcut (about 5 minutes, once)</b>
          <ol className="tips plan-list">
            <li>{key ? "Keep this page open." : "Tap Make import key below, and keep this page open."}</li>
            <li>On your iPhone, open <b>Shortcuts</b> → <b>Automation</b> → <b>＋</b> → <b>Time of Day</b>. Pick an evening time, <b>Daily</b>, and <b>Run Immediately</b>.</li>
            <li>Add <b>Find Health Samples</b>: Type <b>Workouts</b>, Start Date <b>is in the last 2 days</b>.</li>
            <li>Add <b>Repeat with Each</b> (it repeats over those samples). Inside it add two <b>Format Date</b> actions: one for the Repeat Item's <b>Start Date</b>, one for its <b>End Date</b>, both set to <b>ISO 8601</b> with the time included.</li>
            <li>
              Still inside the repeat, add <b>Get Contents of URL</b> with this address:
              <code className="copy" style={{ wordBreak: "break-all" }}>{url}</code>
              <div><button className="btn" onClick={() => copy("url", url)}>{copied === "url" ? "Copied ✓" : "Copy address"}</button></div>
              Tap Show More: Method <b>POST</b>; add a header named <b>Authorization</b> with the value you copied above (it starts with <b>Bearer</b>); Request Body <b>JSON</b> with three text fields: <b>type</b> = the Repeat Item's workout type, <b>start</b> = the first Formatted Date, <b>end</b> = the second. Add <b>kcal</b> = its active energy too, if Shortcuts offers it.
            </li>
            <li>Tap the play button once. This card then says when it last heard from your phone.</li>
          </ol>
          <p className="tiny muted">The key only lets your Shortcut add workouts. It can't read anything from Bloom. Sending the same days again never doubles a workout.</p>
        </div>
      )}
      <div className="stack small">
        <b>Meditation from Waking Up (or any meditation app)</b>
        <ol className="tips plan-list">
          <li>In <b>Waking Up</b>’s settings, turn on <b>Apple Health</b>, so each session is saved to Health as Mindful Minutes. (Check Health → Browse → Mindfulness to see them.)</li>
          <li>In the same Shortcut automation, after the workouts repeat, add another <b>Find Health Samples</b>: Type <b>Mindful Minutes</b>, Start Date <b>is in the last 2 days</b>.</li>
          <li>Add another <b>Repeat with Each</b> with the same two <b>Format Date</b> actions and the same <b>Get Contents of URL</b> (address, POST, Authorization header), but set <b>type</b> to the word <b>Mindful</b>.</li>
        </ol>
        <p className="tiny muted">Each session becomes Meditation with its minutes, and puts a ★ on that day in Calendar → Movement. If Oura logs the same session, it's kept once.</p>
      </div>
      <div className="row wrap">
        <button className={`btn${status?.set ? "" : " primary"}`} disabled={busy} onClick={make}>{status?.set ? "Make a new key" : "Make import key"}</button>
        {status?.set && (
          <button className="btn ghost danger" disabled={busy} onClick={async () => {
            if (!confirm("Turn off the Apple Health import? Workouts already in Bloom stay.")) return;
            setKey("");
            setStatus((await api.removeHealthKey()).status);
          }}>Turn off</button>
        )}
      </div>
    </Fold>
  );
}
