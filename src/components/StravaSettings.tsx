import { useState } from "react";
import { api } from "../lib/api";
import { useRoute, useStore } from "../lib/store";
import { Fold } from "./Fold";

/**
 * Settings → Strava: Ladder and other Apple Health workouts. Oura imports them for its own app but
 * doesn't share them; Strava copies them from Apple Health and lets Bloom read them.
 */
export function StravaSettings() {
  const { strava, setStrava, reload } = useStore();
  const [route] = useRoute();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const justConnected = route[1] === "strava-connected";
  const failed = route[1] === "strava-failed" ? decodeURIComponent(route[2] ?? "") : "";

  const run = async (fn: () => Promise<unknown>) => {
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

  return (
    <Fold title="Strava" id="strava" meta={strava?.connected ? "Connected" : undefined}>
      <p className="muted small">
        For Ladder and other workouts saved to Apple Health. Strava's iPhone app copies them from Health, and Bloom reads them from
        Strava every day. Bloom only reads your activities; a session Oura also logged is kept once.
      </p>
      {justConnected && strava?.connected && <div className="notice">Strava is connected. Bloom pulled your last 90 days.</div>}
      {failed && <div className="notice warn">Strava didn't connect: {failed}</div>}

      {!strava?.configured ? (
        <div className="stack small">
          <b>One-time setup (about 5 minutes)</b>
          <ol className="tips plan-list">
            <li>In the <b>Strava</b> app: You → Settings → <b>Applications, Services and Devices</b> → <b>Health</b>, connect it and turn on importing workouts from Health. Check a Ladder workout shows up in Strava.</li>
            <li>On a computer, go to <b>strava.com/settings/api</b> and create an app: any name (e.g. "Bloom"), Category <b>Data Importer</b>, Website your Bloom address, and <b>Authorization Callback Domain</b> exactly:
              <code className="copy">{strava?.callbackDomain ?? "your Bloom address"}</code></li>
            <li>Copy its <b>Client ID</b> and <b>Client Secret</b>. In Vercel → your Bloom project → Settings → Environment Variables, add <code>STRAVA_CLIENT_ID</code> and <code>STRAVA_CLIENT_SECRET</code>.</li>
            <li>Redeploy, come back here and tap Connect.</li>
          </ol>
        </div>
      ) : strava.connected ? (
        <div className="stack">
          <p className="small">
            Connected. {strava.lastSync ? `Last synced ${new Date(strava.lastSync).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}` : "Not synced yet"}
            {strava.counts ? `: ${strava.counts.workouts} ${strava.counts.workouts === 1 ? "workout" : "workouts"} from Strava.` : "."}
          </p>
          {strava.lastError && <div className="notice warn small">Last sync didn't work: {strava.lastError}</div>}
          <div className="row wrap">
            <button className="btn" disabled={busy} onClick={() => run(async () => { const r = await api.stravaSync(); setStrava(r.strava); await reload(); })}>{busy ? "Syncing…" : "Sync now"}</button>
            <button className="btn ghost danger" disabled={busy} onClick={() => run(async () => { setStrava((await api.stravaDisconnect()).strava); })}>Disconnect</button>
          </div>
        </div>
      ) : (
        <a className="btn primary" href="/api/strava/connect" style={{ alignSelf: "flex-start" }}>Connect Strava</a>
      )}
      {err && <div className="notice warn small">{err}</div>}
    </Fold>
  );
}
