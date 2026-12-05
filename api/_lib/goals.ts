import { cleanGoals, DEFAULT_GOALS, type Goal } from "../../shared/goals.js";
import { q } from "./db.js";

/** Goals storage (served by api/settings.ts at /api/goals; read by the targets engine). */
const GOAL_COLS = `id, rank, kind, target, band_low AS "bandLow", band_high AS "bandHigh", active,
  started::text AS started, ended::text AS ended`;

/** The goals, in rank order. Seeded from the defaults the first time, with weight loss starting today. */
export async function loadGoals(): Promise<Goal[]> {
  const { rows } = await q<Goal>(`SELECT ${GOAL_COLS} FROM goals ORDER BY rank`);
  if (rows.length === DEFAULT_GOALS.length) return cleanGoals(rows);
  const today = new Date().toISOString().slice(0, 10);
  const seeded = cleanGoals([...rows, ...DEFAULT_GOALS.filter((d) => !rows.some((r) => r.kind === d.kind)).map((d) => ({ ...d, started: today }))]);
  await saveGoals(seeded);
  return loadGoals();
}

export async function saveGoals(goals: Goal[]) {
  for (const g of goals) {
    await q(
      `INSERT INTO goals (rank, kind, target, band_low, band_high, active, started, ended, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,now())
       ON CONFLICT (kind) DO UPDATE SET rank=$1, target=$3, band_low=$4, band_high=$5, active=$6, started=$7, ended=$8, updated_at=now()`,
      [g.rank, g.kind, g.target, g.bandLow, g.bandHigh, g.active, g.started, g.ended],
    );
  }
}

