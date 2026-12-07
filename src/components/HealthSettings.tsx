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
        Workouts and meditation saved to Apple Health (Ladder, Waking Up, your Watch) can come into Bloom on their own.
        A website can't read Apple Health, so an app on your iPhone sends them.
      </p>
      {status?.set && !key && (
        <p className="small">
          {status.lastUsed
            ? <>Working. Last sent {when(status.lastUsed)}{status.lastCount !== null && status.lastCount !== undefined ? `, ${status.lastCount} item${status.lastCount === 1 ? "" : "s"}` : ""}.</>
            : <>Key made {status.createdAt ? when(status.createdAt) : ""}. Nothing sent yet: tap Export now in Health Auto Export (or run your Shortcut) once to check it.</>}
        </p>
      )}
      {key && (
        <div className="notice stack" style={{ gap: 8 }}>
          <b className="small">Your import key (shown only now)</b>
          <code className="copy" style={{ wordBreak: "break-all" }}>{key}</code>
          <button className="btn" style={{ alignSelf: "flex-start" }} onClick={() => copy("key", `Bearer ${key}`)}>{copied === "key" ? "Copied ✓" : "Copy “Bearer …”"}</button>
        </div>
      )}
      {(key || !status?.set) && (
        <div className="stack small">
          <b>Easiest: the Health Auto Export app (about 3 minutes)</b>
          <ol className="tips plan-list">
            <li>{key ? "Keep this page open." : "Tap Make import key below, and keep this page open."}</li>
            <li>In <b>Waking Up</b>’s settings, turn on <b>Apple Health</b>, so your sessions land in Health.</li>
            <li>Install <b>Health Auto Export</b> from the App Store and allow it to read Workouts and Mindful Minutes. Its automatic sending is a paid upgrade.</li>
            <li>
              In the app, open <b>Automations</b> → new → <b>REST API</b>. Paste this as the URL:
              <code className="copy" style={{ wordBreak: "break-all" }}>{url}</code>
              <div><button className="btn" onClick={() => copy("url", url)}>{copied === "url" ? "Copied ✓" : "Copy address"}</button></div>
            </li>
            <li>Add a header: key <b>Authorization</b>, value the “Bearer …” you copied above. Format <b>JSON</b>.</li>
            <li>Make one automation for <b>Workouts</b> and one for <b>Health Metrics → Mindful Minutes</b>, turn both on, and tap <b>Export now</b> once.</li>
          </ol>
          <details className="sub-fold">
            <summary className="small">Or build a free iPhone Shortcut instead</summary>
            <ol className="tips plan-list">
              <li><b>Shortcuts</b> → <b>Automation</b> → <b>＋</b> → <b>Time of Day</b>: evening, <b>Daily</b>, <b>Run Immediately</b>, Next.</li>
              <li>Tap <b>New Blank Automation</b> → <b>Add Action</b> → search <b>Health</b> → <b>Find Health Samples</b>: <b>Workouts</b>, last 2 days.</li>
              <li>Add <b>Repeat with Each</b>, and inside it <b>Get Contents of URL</b>: the address above, <b>POST</b>, header <b>Authorization</b> = your “Bearer …”, body <b>JSON</b> with <b>type</b>, <b>start</b> and <b>end</b> = the Repeat Item's type, start date and end date.</li>
              <li>Do the same again with <b>Mindful Minutes</b>, and <b>type</b> set to the word <b>Mindful</b>.</li>
            </ol>
          </details>
          <p className="tiny muted">The key only lets your phone add workouts and meditation. It can't read anything from Bloom. Sending the same days again never doubles anything, and a session Oura also logged is kept once. Each meditation puts a ★ on that day in Calendar → Movement.</p>
        </div>
      )}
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
