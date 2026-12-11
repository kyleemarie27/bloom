import type { VercelRequest } from "@vercel/node";
import { cleanDayEntry, entryEmpty, mergeDay, atOn } from "../../shared/dayEntry.js";
import { cleanTag, normTag, sameSession, type Tag } from "../../shared/tags.js";
import type { DayLog } from "../../shared/types.js";
import { method } from "./auth.js";
import { HttpError, q } from "./db.js";
import { saveMeal } from "./food.js";
import { DAY_COLS } from "./rows.js";
import { recomputeQuietly, requestToday } from "./targets.js";

/**
 * Tags and the day story (docs/PRD.md, "Log everything"). Main account only: bodyRoute checks the role
 * before dispatching here.
 *   /api/body/tags        GET, POST {tag} (with an id: change its amount), DELETE ?id
 *   /api/body/day-entry   POST {entry}: save a reviewed day story as one batch (undo in Import)
 */
export const TAG_COLS = `id, date::text AS date, at, name, amount::float AS amount, source, external_id AS "externalId"`;

export async function loadTags(days = 400): Promise<Tag[]> {
  const rows = (await q<Tag>(`SELECT ${TAG_COLS} FROM tags WHERE date > now() - ($1 || ' days')::interval ORDER BY date, at NULLS FIRST, id`, [String(days)])).rows;
  // Names saved before Bloom read run-together Oura codes ("Socialgathering") are put right once, here.
  const fixes = rows.filter((t) => t.id != null && normTag(t.name) && normTag(t.name) !== t.name);
  for (const t of fixes) {
    t.name = normTag(t.name);
    await q("UPDATE tags SET name=$1 WHERE id=$2", [t.name, t.id]);
  }
  return rows;
}

/**
 * Save one tag. A tag from the day story joins the same tag already logged that day (the larger amount wins).
 * A synced session (external id) is stored once; a meditation seen from both Oura and
 * Apple Health within 10 minutes of each other is one session (the longer one is kept).
 */
export async function saveTag(t: Tag, batchId: number | null = null): Promise<{ tag: Tag; merged: boolean }> {
  if (t.source === "voice") {
    // The story often repeats a tag she already tapped ("two glasses of wine" after tapping Alcohol twice): keep one.
    const { rows } = await q<Tag>(`SELECT ${TAG_COLS} FROM tags WHERE date=$1 AND name=$2 ORDER BY id LIMIT 1`, [t.date, t.name]);
    if (rows[0]) {
      const amount = Math.max(rows[0].amount ?? 0, t.amount ?? 0) || null;
      const r = await q<Tag>(`UPDATE tags SET amount=$1, at=COALESCE(at, $2) WHERE id=$3 RETURNING ${TAG_COLS}`, [amount, t.at ?? null, rows[0].id]);
      return { tag: r.rows[0], merged: true };
    }
  }
  if (t.externalId?.startsWith("oura:tag:")) {
    // A tag she put in Oura joins the same label she logged in Bloom that day (and the next sync finds it by id).
    const { rows } = await q<Tag>(`SELECT ${TAG_COLS} FROM tags WHERE external_id=$1 OR (date=$2 AND name=$3) ORDER BY (external_id=$1) DESC, id LIMIT 1`, [t.externalId, t.date, t.name]);
    if (rows[0]) {
      const r = await q<Tag>(`UPDATE tags SET external_id=COALESCE(external_id, $1), at=COALESCE(at, $2) WHERE id=$3 RETURNING ${TAG_COLS}`, [t.externalId, t.at ?? null, rows[0].id]);
      return { tag: r.rows[0], merged: true };
    }
  }
  if (t.externalId || (t.at && t.source !== "manual")) {
    const { rows } = await q<Tag>(`SELECT ${TAG_COLS} FROM tags WHERE (external_id=$1) OR (date=$2 AND name=$3 AND at IS NOT NULL)`, [t.externalId ?? "", t.date, t.name]);
    const same = rows.find((r) => (t.externalId && r.externalId === t.externalId) || sameSession(r, t));
    if (same) {
      const amount = Math.max(same.amount ?? 0, t.amount ?? 0) || null;
      const r = await q<Tag>(`UPDATE tags SET amount=$1 WHERE id=$2 RETURNING ${TAG_COLS}`, [amount, same.id]);
      return { tag: r.rows[0], merged: true };
    }
  }
  const r = await q<Tag>(
    `INSERT INTO tags (date, at, name, amount, source, external_id, batch_id) VALUES ($1,$2,$3,$4,$5,$6,$7)
     ON CONFLICT (external_id) DO UPDATE SET amount=EXCLUDED.amount RETURNING ${TAG_COLS}`,
    [t.date, t.at ?? null, t.name, t.amount ?? null, t.source ?? "manual", t.externalId ?? null, batchId],
  );
  return { tag: r.rows[0], merged: false };
}

const idOf = (req: VercelRequest) => {
  const id = Number(req.query.id);
  if (!Number.isInteger(id)) throw new HttpError(400, "Missing id.");
  return id;
};

export async function tagsRoute(req: VercelRequest) {
  const m = method(req, "GET", "POST", "DELETE");
  if (m === "DELETE") {
    await q("DELETE FROM tags WHERE id=$1", [idOf(req)]);
    return { ok: true };
  }
  if (m === "POST") {
    const id = Number(req.body?.tag?.id);
    if (Number.isInteger(id) && id > 0) {
      // Change the amount of one already logged (the +/− on a logged tag).
      const t = cleanTag({ ...req.body.tag, date: req.body.tag.date ?? "2000-01-01" });
      const r = await q<Tag>(`UPDATE tags SET amount=$1 WHERE id=$2 RETURNING ${TAG_COLS}`, [t?.amount ?? null, id]);
      if (!r.rows[0]) throw new HttpError(404, "That tag is gone.");
      return { tag: r.rows[0], merged: true };
    }
    const t = cleanTag({ ...req.body?.tag, source: "manual", externalId: null });
    if (!t) throw new HttpError(400, "A tag needs a name and a date.");
    return saveTag(t);
  }
  return { tags: await loadTags() };
}

/** Save a reviewed day story: meals, tags and workouts as one undoable batch; day fields merged in. */
export async function dayEntryRoute(req: VercelRequest) {
  method(req, "POST");
  const east = Number(req.headers["x-bloom-offset"]);
  const offset = Number.isInteger(east) && Math.abs(east) <= 14 * 60 ? east : null;
  const e = cleanDayEntry(req.body?.entry, offset);
  if (!e.date) throw new HttpError(400, "Pick a date.");
  if (entryEmpty(e)) throw new HttpError(400, "There's nothing to save yet.");
  const batch = await q<{ id: number }>(
    "INSERT INTO import_batches (source, counts) VALUES ('day story', $1) RETURNING id",
    [JSON.stringify({ meals: e.meals.length, tags: e.tags.length, workouts: e.workouts.length })],
  );
  const batchId = batch.rows[0].id;
  for (const m of e.meals) await saveMeal(m, batchId);
  for (const t of e.tags) await saveTag(t, batchId);
  for (const w of e.workouts) {
    await q(
      `INSERT INTO workouts (date, type, minutes, start_at, label, source, counts_toward_goal, batch_id) VALUES ($1,$2,$3,$4,$5,'voice',$6,$7)`,
      [e.date, w.type, w.minutes, atOn(e.date, w.time, offset), w.label, w.type !== "walk", batchId],
    );
  }
  if (Object.keys(e.day).length) {
    const { rows } = await q<DayLog>(`SELECT ${DAY_COLS} FROM day_logs WHERE date=$1`, [e.date]);
    const d = mergeDay(rows[0], e.day, e.date);
    // Merged, not replaced, and not tied to the batch: undoing the story never erases what she'd logged by hand.
    await q(
      `INSERT INTO day_logs (date, flow, intercourse, symptoms, mood, cervical_mucus, notes, source, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'voice',now())
       ON CONFLICT (date) DO UPDATE SET flow=$2, intercourse=$3, symptoms=$4, mood=$5, cervical_mucus=$6, notes=$7, updated_at=now()`,
      [d.date, d.flow ?? null, d.intercourse ?? null, d.symptoms ?? null, d.mood ?? null, d.cervical_mucus ?? null, d.notes ?? null],
    );
  }
  await recomputeQuietly(requestToday(req));
  return { ok: true, batchId };
}
