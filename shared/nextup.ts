import { addDays, diffDays } from "./dates.js";
import { lmpForDueDate, standardSchedule, type ScheduleItem } from "./pregnancy.js";
import type { Appointment, Pregnancy } from "./types.js";

/**
 * What's next in the pregnancy, for the hero's one line and the calendar. Booked appointments win:
 * once the first visit is booked (at week 7 or week 11, it doesn't matter), its date replaces the
 * typical week 8–10 window. Windows are typical timing, never rules.
 */

/** Short names for the hero line. */
export const SHORT: Record<string, string> = {
  "call-ob": "first visit", "first-visit": "first visit", nipt: "NIPT", nt: "NT scan", afp: "AFP screen",
  anatomy: "anatomy scan", glucose: "glucose test", rhogam: "Rh shot", tdap: "Tdap vaccine", rsv: "RSV vaccine",
  every2: "visits every 2 weeks", gbs: "GBS swab", weekly: "weekly visits",
};

/** How a typed appointment title maps onto the schedule, when Ask or she didn't pick a kind. */
const MATCH: [string, RegExp][] = [
  ["first-visit", /first|intake|dating|confirm|initial|new ob/i],
  ["nipt", /nipt|cell.?free|panorama|harmony|natera|maternit/i],
  ["nt", /\bnt\b|nuchal/i],
  ["afp", /\bafp\b|quad/i],
  ["anatomy", /anatomy|anatomical|20.?week/i],
  ["glucose", /glucose|\bgtt\b|diabetes/i],
  ["tdap", /tdap|whooping/i],
  ["rsv", /\brsv\b/i],
  ["gbs", /\bgbs\b|group b|strep/i],
];

export function kindOf(a: Pick<Appointment, "title" | "kind">): string | null {
  if (a.kind) return a.kind;
  return MATCH.find(([, re]) => re.test(a.title))?.[0] ?? null;
}

/** Items that make a good "next thing": the ones everyone has, not the optional or ongoing ones. */
const HERO_ITEMS = new Set(["first-visit", "anatomy", "glucose", "tdap", "gbs"]);

export type NextUp =
  | { state: "today"; id: string; title: string; date: string; days: 0; time?: string | null; place?: string | null }
  | { state: "booked"; id: string; title: string; date: string; days: number; time?: string | null; place?: string | null }
  | { state: "window"; id: string; title: string; from: string; to: string; days: number }
  | { state: "now"; id: string; title: string; from: string; to: string; days: 0 }
  | { state: "milestone"; id: string; title: string; date: string; days: number };

/** Milestones to count down to when no appointment or window is nearer. */
const MILESTONES: { id: string; week: number; title: string }[] = [
  { id: "t2", week: 14, title: "second trimester" },
  { id: "halfway", week: 20, title: "halfway" },
  { id: "t3", week: 28, title: "third trimester" },
  { id: "term", week: 37, title: "full term" },
  { id: "due", week: 40, title: "due date" },
];

export function nextUp(preg: Pregnancy, today: string, schedule: ScheduleItem[] = standardSchedule(preg)): NextUp | null {
  const appts = (preg.appointments ?? []).map((a) => ({ ...a, k: kindOf(a) }));
  const bookedKinds = new Set(appts.map((a) => a.k).filter(Boolean));

  const options: NextUp[] = [];
  for (const a of appts) {
    const days = diffDays(a.date, today);
    if (days < 0) continue;
    const title = a.k ? cap(SHORT[a.k]) : a.title;
    options.push(days === 0
      ? { state: "today", id: a.id, title, date: a.date, days: 0, time: a.time, place: a.place }
      : { state: "booked", id: a.id, title, date: a.date, days, time: a.time, place: a.place });
  }
  for (const s of schedule) {
    if (!HERO_ITEMS.has(s.id)) continue;
    if (bookedKinds.has(s.id)) continue;
    if (s.to < today) continue;
    const days = diffDays(s.from, today);
    options.push(days <= 0
      ? { state: "now", id: s.id, title: cap(SHORT[s.id]), from: s.from, to: s.to, days: 0 }
      : { state: "window", id: s.id, title: cap(SHORT[s.id]), from: s.from, to: s.to, days });
  }
  const lmp = lmpForDueDate(preg.dueDate);
  for (const m of MILESTONES) {
    const date = addDays(lmp, m.week * 7);
    const days = diffDays(date, today);
    if (days > 0) { options.push({ state: "milestone", id: m.id, title: cap(m.title), date, days }); break; }
  }
  // Today beats an open window, which beats a countdown; then the soonest. On a tie, booked beats
  // a window, and a window beats a milestone.
  const rank = { today: 0, now: 1, booked: 2, window: 3, milestone: 4 } as const;
  const first = (n: NextUp) => (n.state === "today" ? 0 : n.state === "now" ? 1 : 2);
  options.sort((a, b) => first(a) - first(b) || a.days - b.days || rank[a.state] - rank[b.state]);
  return options[0] ?? null;
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
