import type { VercelRequest } from "@vercel/node";
import { isISODate } from "../shared/dates.js";
import { cleanScan } from "../shared/scans.js";
import { cleanGoals, DEFAULT_GOALS, type Goal } from "../shared/goals.js";
import { DEFAULT_SETTINGS, type Pregnancy, type Scan, type Settings } from "../shared/types.js";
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
    .filter((x: any) => isISODate(x?.date) && text(x?.title))
    .slice(0, 200)
    .map((x: any) => ({ id: id(x.id), date: x.date, title: text(x.title, 120)!, notes: text(x.notes) }));
  return {
    positiveTestDate: p.positiveTestDate, lmp: p.lmp, dueDate: p.dueDate, dueDateSource: source, ended, questions, appointments,
    momName: text(p.momName, 40), partnerName: text(p.partnerName, 40),
    scans: (Array.isArray(p.scans) ? p.scans : []).slice(0, 60).map((x: unknown) => cleanScan(x)).filter((x: Scan | null): x is Scan => !!x)
      .sort((a: Scan, b: Scan) => a.date.localeCompare(b.date)),
    datedBy: source === "scan" ? text(p.datedBy, 40) : null,
    timeline: p.timeline === "body" ? "body" : "dates",
  };
}

const GOAL_COLS = `id, rank, kind, target, band_low AS "bandLow", band_high AS "bandHigh", active,
  started::text AS started, ended::text AS ended`;

/** The goals, in rank order. Seeded from the defaults the first time, with weight loss starting today. */
async function loadGoals(): Promise<Goal[]> {
  const { rows } = await q<Goal>(`SELECT ${GOAL_COLS} FROM goals ORDER BY rank`);
  if (rows.length === DEFAULT_GOALS.length) return cleanGoals(rows);
  const today = new Date().toISOString().slice(0, 10);
  const seeded = cleanGoals([...rows, ...DEFAULT_GOALS.filter((d) => !rows.some((r) => r.kind === d.kind)).map((d) => ({ ...d, started: today }))]);
  await saveGoals(seeded);
  return loadGoals();
}

async function saveGoals(goals: Goal[]) {
  for (const g of goals) {
    await q(
      `INSERT INTO goals (rank, kind, target, band_low, band_high, active, started, ended, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,now())
       ON CONFLICT (kind) DO UPDATE SET rank=$1, target=$3, band_low=$4, band_high=$5, active=$6, started=$7, ended=$8, updated_at=now()`,
      [g.rank, g.kind, g.target, g.bandLow, g.bandHigh, g.active, g.started, g.ended],
    );
  }
}

/**
 * GET /api/goals → { goals }   PUT /api/goals { goals } → { goals }
 * (Vercel rewrites /api/goals to /api/settings?goals=1.) Main account only: goals carry weight targets.
 */
async function goalsRoute(req: VercelRequest) {
  await requireRole(req, "me");
  const m = method(req, "GET", "PUT");
  if (m === "PUT") await saveGoals(cleanGoals(req.body?.goals));
  return { goals: await loadGoals() };
}

export default route(async (req: VercelRequest) => {
  if (req.query.goals) return goalsRoute(req);
  const m = method(req, "GET", "PUT");
  if (m === "PUT") {
    let b = req.body?.settings ?? {};
    if ((await getSession(req))?.role === "partner") {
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
    };
    await q(
      "INSERT INTO settings (key, value) VALUES ('main', $1) ON CONFLICT (key) DO UPDATE SET value=$1",
      [JSON.stringify(s)],
    );
    return { settings: s };
  }
  const { rows } = await q<{ value: Settings }>("SELECT value FROM settings WHERE key='main'");
  return { settings: { ...DEFAULT_SETTINGS, ...(rows[0]?.value ?? {}) } };
});
