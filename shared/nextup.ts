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

/**
 * Appointments that belong to this pregnancy: on or after the positive test (or the last period, when
 * there's no test date). An older visit saved alongside, from a past cycle, is never "your first visit".
 */
export function thisPregnancyAppointments(preg: Pregnancy) {
  const from = preg.positiveTestDate || lmpForDueDate(preg.dueDate);
  return (preg.appointments ?? []).filter((a) => a.date >= from);
}

export function nextUp(preg: Pregnancy, today: string, schedule: ScheduleItem[] = standardSchedule(preg)): NextUp | null {
  const appts = thisPregnancyAppointments(preg).map((a) => ({ ...a, k: kindOf(a) }));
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

const KINDS = new Set(["call-ob", "first-visit", "nipt", "nt", "afp", "anatomy", "glucose", "rhogam", "tdap", "rsv", "every2", "gbs", "weekly"]);

/** An appointment as stored: date and title required; time ("HH:MM"), place and kind optional. */
export function cleanAppointment(x: any, id: string): Appointment | null {
  const str = (v: unknown, n: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : null);
  if (!x || typeof x.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(x.date)) return null;
  const title = str(x.title, 120);
  if (!title) return null;
  const time = typeof x.time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(x.time) ? x.time : null;
  return { id, date: x.date, title, notes: str(x.notes, 500), time, place: str(x.place, 120), kind: KINDS.has(x.kind) ? x.kind : null };
}

/** One row of "What's coming": a booked appointment, a typical window, or a milestone. */
export interface ComingItem {
  id: string;
  kind: "booked" | "window" | "milestone";
  /** The schedule item it is, when known (first-visit, nt...). */
  sched: string | null;
  title: string;
  what: string | null;
  from: string;
  to: string;
  weekFrom: number;
  weekTo: number;
  time?: string | null;
  place?: string | null;
  optional?: boolean;
  /** Days from today to its start (negative once started). */
  days: number;
  past: boolean;
}

const MILESTONE_ROWS: { id: string; week: number; title: string; what: string }[] = [
  { id: "t2", week: 14, title: "Second trimester", what: "The first trimester ends with week 13. For many, the nausea and tiredness start to ease." },
  { id: "halfway", week: 20, title: "Halfway", what: "Twenty weeks: halfway to the due date." },
  { id: "t3", week: 28, title: "Third trimester", what: "The last stretch. Visits usually move to every two weeks." },
  { id: "term", week: 37, title: "Full term", what: "From 37 weeks, baby counts as full term." },
  { id: "due", week: 40, title: "Due date", what: "Only about 1 in 20 babies arrive on the day; anywhere from 37 to 42 weeks is typical." },
];

/**
 * Everything on the pregnancy calendar, in date order: booked appointments (they replace the typical
 * window of the same kind, whatever week they fall in), the windows not yet booked, and milestones.
 * Calling to book is left out: an unbooked first visit carries that nudge.
 */
export function whatsComing(preg: Pregnancy, today: string, schedule: ScheduleItem[] = standardSchedule(preg)): ComingItem[] {
  const lmp = lmpForDueDate(preg.dueDate);
  const weekOf = (d: string) => Math.floor(diffDays(d, lmp) / 7);
  const byId = new Map(schedule.map((s) => [s.id, s]));
  const booked = thisPregnancyAppointments(preg).map((a) => ({ a, k: kindOf(a) }));
  const bookedKinds = new Set(booked.map((b) => b.k).filter(Boolean));
  const items: ComingItem[] = [];
  for (const { a, k } of booked) {
    const s = k ? byId.get(k) : undefined;
    const w = weekOf(a.date);
    items.push({
      id: a.id, kind: "booked", sched: k, title: s ? cap(SHORT[k!]) : a.title, what: s?.what ?? a.notes ?? null,
      from: a.date, to: a.date, weekFrom: w, weekTo: w, time: a.time, place: a.place, days: diffDays(a.date, today), past: a.date < today,
    });
  }
  for (const s of schedule) {
    if (s.id === "call-ob" || bookedKinds.has(s.id)) continue;
    items.push({
      id: s.id, kind: "window", sched: s.id, title: s.title, what: s.what, from: s.from, to: s.to, weekFrom: s.fromWeek, weekTo: s.toWeek,
      optional: s.optional, days: diffDays(s.from, today), past: s.to < today,
    });
  }
  for (const m of MILESTONE_ROWS) {
    const d = addDays(lmp, m.week * 7);
    items.push({ id: m.id, kind: "milestone", sched: null, title: m.title, what: m.what, from: d, to: d, weekFrom: m.week, weekTo: m.week, days: diffDays(d, today), past: d < today });
  }
  return items.sort((x, y) => x.from.localeCompare(y.from) || (x.kind === "booked" ? -1 : 0) - (y.kind === "booked" ? -1 : 0));
}

/**
 * Ask's "add appointment", applied: when an appointment of the same kind is already saved (she says
 * "the first visit moved to the 13th"), it's moved rather than added twice. Returns the new list and
 * whether it moved one.
 */
export function upsertAppointment(list: Appointment[], next: Omit<Appointment, "id">, newId: string): { list: Appointment[]; moved: Appointment | null } {
  const k = kindOf(next);
  const same = k ? list.find((a) => kindOf(a) === k) : undefined;
  if (same) {
    const moved = { ...same, date: next.date, time: next.time ?? same.time ?? null, place: next.place ?? same.place ?? null, kind: same.kind ?? k };
    return { list: list.map((a) => (a.id === same.id ? moved : a)), moved: same };
  }
  return { list: [...list, { ...next, id: newId, kind: next.kind ?? k }], moved: null };
}

/** "09:30" → "9:30am", "14:00" → "2pm". Empty for no time. */
export function clockLabel(t?: string | null): string {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  return `${((h + 11) % 12) + 1}${m ? `:${String(m).padStart(2, "0")}` : ""}${h < 12 ? "am" : "pm"}`;
}
