import { useState } from "react";
import { nightWatch, type Signal } from "../../shared/nightwatch";
import { addDays, localToday, prettyDate } from "../../shared/dates";
import type { Pregnancy } from "../../shared/types";
import { useStore } from "../lib/store";
import { newId, useSavePregnancy } from "../lib/pregnancy";

const NAME: Record<Signal, string> = { temp: "temperature", resp: "breathing rate", hr: "heart rate" };
const UNIT: Record<Signal, (x: number) => string> = {
  temp: (x) => `${Math.abs(x).toFixed(2)} °C`,
  resp: (x) => `${Math.abs(x).toFixed(1)} breaths/min`,
  hr: (x) => `${Math.abs(Math.round(x))} bpm`,
};
const KEY = "bloom.nightwatch.dismissed";
const QUESTION = "My Oura temperature, breathing rate or heart rate eased down for a few nights. Is that worth checking?";

const list = (xs: string[]) => (xs.length < 3 ? xs.join(" and ") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

/**
 * A quiet heads-up on Today, weeks 5 to 10 only, when two or more overnight signals have eased
 * down together (shared/nightwatch.ts decides; this only words it). Shown to both of them (her
 * choice, Dec 2026); `partner` words it for Ty. Shows nothing when the nights look steady.
 */
export function NightWatchCard({ preg, gaDay, today, partner = false }: { preg: Pregnancy; gaDay: number; today: string; partner?: boolean }) {
  const { wearable } = useStore();
  const save = useSavePregnancy();
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(KEY) ?? "");
  const w = nightWatch(wearable, today, preg.ended ? null : gaDay);
  if (w.status !== "dip") return null;
  // "Got it" hides it for 3 days; if the dip is still there after that, it comes back once.
  if (dismissed && dismissed > addDays(today, -3)) return null;

  const names = w.down.map((s) => NAME[s]);
  const mom = preg.momName?.trim();
  const her = !partner ? "Your" : mom ? `${mom}'s` : "Her";
  const asked = preg.questions.some((q) => q.text === QUESTION && !q.done);
  return (
    <section className="card night-watch" aria-label="A heads-up from the nights">
      <h3 className="card-h">{partner ? "A heads-up from her nights" : "A heads-up from your nights"}</h3>
      <p className="small">
        {her} {list(names)} {names.length > 1 ? "have" : "has"} sat a little lower since {prettyDate(w.since)}. This early, they
        usually climb until about week 9.
      </p>
      <p className="tiny muted night-watch-nums">
        {w.reads.filter((r) => r.down && r.change !== null).map((r) => `${NAME[r.signal]} ${UNIT[r.signal](r.change!)} lower`).join(" · ")}
      </p>
      <p className="small">
        In Oura's study of 10,318 pregnancies, a dip like this showed up, on average, in the week before an early loss. It
        compared groups, not one person, so a dip alone can't tell {partner ? "anyone" : "you"} how things are going.
      </p>
      <p className="small">
        {partner
          ? "If she has bleeding, cramping or pain, call the OB together. Otherwise, wait and watch with her, or ask at the next visit."
          : "Bleeding, cramping or pain: call your OB. Otherwise, wait and watch, or ask at your next visit."}
      </p>
      <div className="row night-watch-acts">
        <button className="btn small ghost" disabled={asked}
          onClick={() => save({ questions: [...preg.questions, { id: newId(), text: QUESTION, created: localToday(), done: null }] })}>
          {asked ? "On the questions list ✓" : "+ Add to doctor questions"}
        </button>
        <button className="btn small ghost" onClick={() => { localStorage.setItem(KEY, today); setDismissed(today); }}>Got it</button>
      </div>
    </section>
  );
}

