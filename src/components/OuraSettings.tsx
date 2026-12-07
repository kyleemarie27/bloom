import { useState } from "react";
import { tempDeltaF } from "../../shared/units";
import { api } from "../lib/api";
import { useRoute, useStore } from "../lib/store";
import { Fold } from "./Fold";

/** Connect Oura: setup steps until the keys are in Vercel, then one Connect button. */
export function OuraSettings() {
  const { oura, wearable, syncOura, reload } = useStore();
  const [route] = useRoute();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const justConnected = route[1] === "oura-connected";
  const failed = route[1] === "oura-failed" ? decodeURIComponent(route[2] ?? "") : "";
  const last = wearable.filter((w) => w.tempDev !== null).at(-1);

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

  // What Oura won't share: refused on the last sync, or left out of what it granted at sign-in.
  const grantedList = oura?.granted?.split(/[ ,]+/).map((x) => x.replace(/^.*:/, "")) ?? null;
  const missing = [...new Set([...(oura?.refused ?? []),
    ...(grantedList ? (["workout", "session", "tag", "stress", "heart_health"] as const).filter((x) => !grantedList.includes(x)) : [])])];

  return (
    <Fold title="Oura" id="oura">
      <p className="muted small">
        Bloom reads your nightly temperature, resting heart rate and HRV from Oura once a day. A temperature rise that holds for
        3 nights confirms you ovulated. Nothing is sent to Oura, and your tokens stay in your own database.
      </p>
      {justConnected && oura?.connected && <div className="notice">Oura is connected. Bloom pulled your last 90 nights.</div>}
      {failed && <div className="notice warn">Oura didn't connect: {failed}</div>}

      {!oura?.configured ? (
        <div className="stack small">
          <b>One-time setup (about 5 minutes)</b>
          <ol className="tips plan-list">
            <li>Go to <b>cloud.ouraring.com/oauth/applications</b>, sign in with your Oura account and choose <b>New application</b>.</li>
            <li>
              Fill in any name (e.g. "Bloom"), and set the <b>Redirect URI</b> to exactly:
              <code className="copy">{oura?.redirectUri ?? "https://<your Bloom address>/api/oura/callback"}</code>
              Tick the <b>daily</b>, <b>personal</b>, <b>workout</b> and <b>session</b> scopes.
            </li>
            <li>Copy the <b>Client ID</b> and <b>Client Secret</b> it gives you.</li>
            <li>In Vercel → your Bloom project → Settings → Environment Variables, add <code>OURA_CLIENT_ID</code> and <code>OURA_CLIENT_SECRET</code>. Add <code>CRON_SECRET</code> too (any long random string) so the daily sync runs on its own.</li>
            <li>Redeploy, come back here and tap Connect.</li>
          </ol>
        </div>
      ) : oura.connected ? (
        <div className="stack">
          <p className="small">
            Connected.{" "}
            {oura.lastSync ? `Last synced ${new Date(oura.lastSync).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}.` : "Not synced yet."}
            {last && ` Last night: ${tempDeltaF(last.tempDev!, 2)}${last.rhr ? `, resting HR ${last.rhr}` : ""}${last.hrv ? `, HRV ${Math.round(last.hrv)}` : ""}.`}
          </p>
          {oura.counts && <p className="tiny muted">Last sync, from Oura: {countLine(oura.counts)}.</p>}
          {oura.counts?.workouts === 0 && (
            <p className="tiny muted">Oura sent no workouts, so there's nothing for Bloom to add yet. Bloom only gets workouts that show in the Oura app's activity list, so check they're there, then tap Sync now.</p>
          )}
          {oura.lastError && <div className="notice warn small">Last sync didn't work: {oura.lastError}</div>}
          {(!oura.workouts || !oura.sessions || missing.length > 0) && (
            <div className="notice small stack" style={{ gap: 8 }}>
              <span>{missing.length
                ? <>Oura isn't sharing your {listOf(missing.map((r) => OURA_PART[r] ?? r))} with Bloom. Usually the Bloom app you registered with Oura doesn't allow them yet: go to <b>cloud.ouraring.com/oauth/applications</b>, open Bloom, tick {listOf(missing.map((r) => OURA_BOX[r] ?? r))}, save, then tap Reconnect and leave every box ticked. Your nights stay as they are.{oura.granted ? <span className="tiny muted" style={{ display: "block", marginTop: 6 }}>Oura granted: {oura.granted}</span> : null}</>
                : `Reconnect once so Bloom can bring in your Oura ${!oura.workouts ? "workouts and " : ""}meditation sessions. Your nights stay as they are.`}</span>
              <a className="btn" href="/api/oura/connect" style={{ alignSelf: "flex-start" }}>Reconnect Oura</a>
            </div>
          )}
          <p className="tiny muted">Oura only has last night once your ring has synced to the Oura app, so open it in the morning before Bloom.</p>
          <div className="row wrap">
            <button className="btn" disabled={busy} onClick={() => run(() => syncOura(true))}>{busy ? "Syncing…" : "Sync now"}</button>
            <button className="btn ghost danger" disabled={busy} onClick={() => run(async () => { await api.ouraDisconnect(); await reload(); })}>Disconnect</button>
          </div>
        </div>
      ) : (
        <a className="btn primary" href="/api/oura/connect">Connect Oura</a>
      )}
      {err && <div className="notice warn small">{err}</div>}
    </Fold>
  );
}

const COUNT_LABEL: [string, string, string][] = [
  ["workouts", "workout", "workouts"], ["tags", "tag", "tags"], ["sessions", "session", "sessions"],
  ["stressDays", "day of stress", "days of stress"], ["heartDays", "heart health reading", "heart health readings"], ["nights", "night", "nights"],
];
const countLine = (c: Record<string, number>) =>
  COUNT_LABEL.filter(([k]) => typeof c[k] === "number").map(([k, one, many]) => `${c[k]} ${c[k] === 1 ? one : many}`).join(", ");

const OURA_PART: Record<string, string> = {
  workout: "workouts", session: "meditation sessions", daily_activity: "steps and activity", tag: "tags", stress: "stress and resilience", heart_health: "heart health",
};
/** The box names on Oura's app page. */
const OURA_BOX: Record<string, string> = { workout: "Workout", session: "Session", daily_activity: "Daily", tag: "Tag", stress: "Stress", heart_health: "Heart Health" };
const listOf = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
