import type { VercelRequest } from "@vercel/node";
import { cleanContact, type CareContact } from "../../shared/care.js";
import { method } from "./auth.js";
import { HttpError, q } from "./db.js";

const COLS = `id, name, role, practice, phone, email, portal_url AS "portalUrl", notes`;

export async function loadContacts(): Promise<CareContact[]> {
  return (await q<CareContact>(`SELECT ${COLS} FROM care_contacts ORDER BY created_at, id`)).rows;
}

/**
 * GET /api/care → { contacts }   POST /api/care { contact } → { contact }   DELETE /api/care?id=N
 * (Vercel rewrites /api/care to /api/settings?care=1.) Care information is shared: both logins may
 * read and edit the care team, so Ty can make the calls (CLAUDE.md rule 4).
 */
export async function careRoute(req: VercelRequest) {
  const m = method(req, "GET", "POST", "DELETE");
  if (m === "DELETE") {
    await q("DELETE FROM care_contacts WHERE id=$1", [Number(req.query.id)]);
    return { ok: true };
  }
  if (m === "POST") {
    const c = cleanContact(req.body?.contact);
    if (!c) throw new HttpError(400, "A contact needs a name.");
    const vals = [c.name, c.role, c.practice, c.phone, c.email, c.portalUrl, c.notes];
    const { rows } = c.id
      ? await q<CareContact>(`UPDATE care_contacts SET name=$1, role=$2, practice=$3, phone=$4, email=$5, portal_url=$6, notes=$7, updated_at=now() WHERE id=$8 RETURNING ${COLS}`, [...vals, c.id])
      : await q<CareContact>(`INSERT INTO care_contacts (name, role, practice, phone, email, portal_url, notes) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING ${COLS}`, vals);
    if (!rows[0]) throw new HttpError(404, "That contact is gone.");
    return { contact: rows[0] };
  }
  return { contacts: await loadContacts() };
}
