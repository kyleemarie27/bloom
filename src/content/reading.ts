import type { Phase } from "../../shared/cycle";
import { addDays, diffDays } from "../../shared/dates";
import type { Prediction } from "../../shared/prediction";

/**
 * Today's reading: the one sentence under the cycle ring. Hand-written openers by phase, a clause on
 * last night, then the one thing that matters next (shown in italics). No diagnosis, no numbers to fear.
 */
const OPENER: Record<Phase, string> = {
  menstrual: "A reset: your body is starting over",
  follicular: "Estrogen is climbing",
  fertile: "You're in your window",
  ovulation: "Ovulation is close",
  tww_early: "Progesterone is rising; this is the wait",
  tww_mid: "Deep in the wait",
  tww_late: "Late in the wait",
  late: "Your period is due",
  unknown: "Let's get to know your cycle",
};

const weekday = (d: string) => new Date(d + "T12:00:00").toLocaleDateString(undefined, { weekday: "long" });
const soon = (today: string, d: string) => {
  const n = diffDays(d, today);
  return n === 0 ? "today" : n === 1 ? "tomorrow" : n < 7 ? weekday(d) : new Date(d + "T12:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" });
};

export interface Reading { lead: string; em: string | null; tail: string | null }

export function readingFor(phase: Phase, today: string, p: Prediction | null, sleepScore: number | null | undefined, partner = false, name = "she"): Reading {
  let lead = OPENER[phase];
  if (partner) lead = lead.replace(/^You're/, `${name}'s`).replace(/your body/, "her body").replace(/^Your/, "Her");
  if (!partner && sleepScore != null) lead += sleepScore >= 82 ? ", and you slept deeply." : sleepScore < 65 ? ", after a light night." : ".";
  else lead += ".";
  let em: string | null = null;
  if (p && p.ovulation === "not_yet") {
    // The same fertile window goalState() uses: five days before the likely start (sperm keep that long).
    const opens = addDays(p.likely.start, -5);
    if (today < opens) em = `${partner ? "Her" : "Your"} window opens ${soon(today, opens)}`;
    else if (today < addDays(p.likely.start, -2)) em = `${partner ? "Her" : "Your"} fertile window is open`;
    else if (today <= p.likely.end) em = "These are the days that count";
  } else if (p && p.ovulationDate && phase !== "menstrual") {
    const test = addDays(p.ovulationDate, 12);
    if (today < test) em = `A test means something from ${soon(today, test)}`;
  }
  const tail = !partner && p?.today ? p.today.replace(/\.$/, "") : null;
  return { lead, em, tail };
}
