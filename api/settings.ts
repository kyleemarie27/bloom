import type { VercelRequest } from "@vercel/node";
import { cleanAppointment } from "../shared/nextup.js";
import { isISODate } from "../shared/dates.js";
import { cleanScan } from "../shared/scans.js";
import { cleanGoals } from "../shared/goals.js";
import { loadGoals, saveGoals } from "./_lib/goals.js";
import { careRoute } from "./_lib/care.js";
import { recomputeTargets, requestToday } from "./_lib/targets.js";
import { DEFAULT_SETTINGS, type Appointment, type Pregnancy, type Scan, type Settings } from "../shared/types.js";
import { getSession, method, requireRole, route } from "./_lib/auth.js";
import { HttpError, q } from "./_lib/db.js";

const clamp = (v: unknown, lo: number, hi: number, d: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : d;
};

const text = (v: unknown, max = 500) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const id = (v: unknown) => text(v, 40) ?? Math.random().toString(36).slice(2, 10);

/** Validate the pregnancy object; anything malformed becomes null (cycle mode). */
function cleanPregnancy(p: any): Pregnancy | null {
  if (!p || typeof p !== "object") return null;
  if (!isISODate(p.lmp) || !isISODate(p.dueDate) || !isISODate(p.positiveTestDate)) return null;
  const source = ["lmp", "ovulation", "doctor", "scan"].includes(p.dueDateSource) ? p.dueDateSource : "lmp";
  const ended =
    p.ended && isISODate(p.ended.date) && ["birth", "loss", "other"].includes(p.ended.reason)
      ? { date: p.ended.date, reason: p.ended.reason }
      : null;
  const questions = (Array.isArray(p.questions) ? p.questions : [])
    .filter((x: any) => text(x?.text))
    .slice(0, 200)
    .map((x: any) => ({
      id: id(x.id),
      text: text(x.text)!,
      created: isISODate(x.created) ? x.created : p.positiveTestDate,
      done: isISODate(x.done) ? x.done : null,
    }));
  const appointments = (Array.isArray(p.appointments) ? p.appointments : [])
    .slice(0, 200)
    .map((x: any) => cleanAppointment(x, id(x?.id)))
    .filter((x: Appointment | null): x is Appointment => !!x);
  return {
    positiveTestDate: p.positiveTestDate, lmp: p.lmp, dueDate: p.dueDate, dueDateSource: source, ended, questions, appointments,
    momName: text(p.momName, 40), partnerName: text(p.partnerName, 40),
    scans: (Array.isArray(p.scans) ? p.scans : []).slice(0, 60).map((x: unknown) => cleanScan(x)).filter((x: Scan | null): x is Scan => !!x)
      .sort((a: Scan, b: Scan) => a.date.localeCompare(b.date)),
    datedBy: source === "scan" ? text(p.datedBy, 40) : null,
    handled: p.handled && typeof p.handled === "object"
      ? Object.fromEntries(Object.entries(p.handled).filter(([k, v]) => /^[a-z-]{1,40}$/.test(k) && isISODate(v)).slice(0, 20)) as Record<string, string> : null,
    timeline: p.timeline === "body" ? "body" : "dates",
    ovulationDate: source === "ovulation" && isISODate(p.ovulationDate) ? p.ovulationDate : null,
  };
}

/**
 * GET /api/goals → { goals }   PUT /api/goals { goals } → { goals }
 * (Vercel rewrites /api/goals to /api/settings?goals=1.) Main account only: goals carry weight targets.
 */
async function goalsRoute(req: VercelRequest) {
  await requireRole(req, "me");
  const m = method(req, "GET", "PUT");
  if (m === "PUT") {
    await saveGoals(cleanGoals(req.body?.goals));
    await recomputeTargets(requestToday(req)); // a goal change can change the day's mode
  }
  return { goals: await loadGoals() };
}

/** The partner never sees height (it gives BMI, and with it weight). */
const forRole = (s: Settings, role: string | undefined): Settings => (role === "partner" ? { ...s, heightIn: null } : s);

export default route(async (req: VercelRequest) => {
  if (req.query.goals) return goalsRoute(req);
  if (req.query.care) return careRoute(req);
  const m = method(req, "GET", "PUT");
  const role = (await getSession(req))?.role;
  if (m === "PUT") {
    let b = req.body?.settings ?? {};
    if (role === "partner") {
      // The partner can add doctor questions and appointments, and nothing else.
      const { rows } = await q<{ value: Settings }>("SELECT value FROM settings WHERE key='main'");
      const cur = { ...DEFAULT_SETTINGS, ...(rows[0]?.value ?? {}) };
      if (!cur.pregnancy) throw new HttpError(403, "Only available on the main account.");
      b = { ...cur, pregnancy: { ...cur.pregnancy, questions: b.pregnancy?.questions, appointments: b.pregnancy?.appointments } };
    }
    const pregnancy = cleanPregnancy(b.pregnancy);
    const s: Settings = {
      cycleLength: clamp(b.cycleLength, 20, 45, DEFAULT_SETTINGS.cycleLength),
      lutealLength: clamp(b.lutealLength, 9, 17, DEFAULT_SETTINGS.lutealLength),
      periodLength: clamp(b.periodLength, 2, 10, DEFAULT_SETTINGS.periodLength),
      ttc: pregnancy && !pregnancy.ended ? false : b.ttc !== false,
      ttcSince: isISODate(b.ttcSince) ? b.ttcSince : null,
      over35: b.over35 === true,
      pregnancy,
      waitList: Array.isArray(b.waitList)
        ? b.waitList.map((x: unknown) => text(x, 120)).filter((x: string | null): x is string => !!x).slice(0, 20)
        : DEFAULT_SETTINGS.waitList,
      quietWait: b.quietWait !== false,
      names: b.names && typeof b.names === "object" ? { me: text(b.names.me, 40), partner: text(b.names.partner, 40) } : null,
      dexaEveryMonths: clamp(b.dexaEveryMonths, 0, 24, DEFAULT_SETTINGS.dexaEveryMonths!),
      heightIn: b.heightIn == null || b.heightIn === "" ? null : clamp(b.heightIn, 48, 84, null as unknown as number),
    };
    await q(
      "INSERT INTO settings (key, value) VALUES ('main', $1) ON CONFLICT (key) DO UPDATE SET value=$1",
      [JSON.stringify(s)],
    );
    return { settings: forRole(s, role) };
  }
  const { rows } = await q<{ value: Settings }>("SELECT value FROM settings WHERE key='main'");
  return { settings: forRole({ ...DEFAULT_SETTINGS, ...(rows[0]?.value ?? {}) }, role) };
});
