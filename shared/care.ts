import { SHORT, whatsComing, type ComingItem } from "./nextup.js";
import type { Pregnancy } from "./types.js";

/**
 * The care team and the calls that keep it moving (docs/PRD.md → M5). Pure functions shared by the
 * app and the API. Care information is shared with the partner (CLAUDE.md rule 4): both logins read
 * and edit contacts, and both see the same calls to make.
 */

export type CareRole = "ob" | "office" | "nurse" | "hospital" | "pcp" | "dietitian" | "insurance" | "pharmacy" | "other";

export const CARE_ROLES: { id: CareRole; label: string; icon: string }[] = [
  { id: "ob", label: "OB or midwife", icon: "🩺" },
  { id: "office", label: "Practice front desk", icon: "📋" },
  { id: "nurse", label: "Nurse line", icon: "☎️" },
  { id: "hospital", label: "Hospital or birth center", icon: "🏥" },
  { id: "pcp", label: "Primary care", icon: "👩‍⚕️" },
  { id: "dietitian", label: "Dietitian", icon: "🥗" },
  { id: "insurance", label: "Insurance", icon: "🧾" },
  { id: "pharmacy", label: "Pharmacy", icon: "💊" },
  { id: "other", label: "Other", icon: "📇" },
];
export const roleLabel = (r: CareRole) => CARE_ROLES.find((x) => x.id === r)?.label ?? "Other";
export const roleIcon = (r: CareRole) => CARE_ROLES.find((x) => x.id === r)?.icon ?? "📇";

export interface CareContact {
  id?: number;
  name: string;
  role: CareRole;
  practice: string | null;
  phone: string | null;
  email: string | null;
  portalUrl: string | null;
  notes: string | null;
}

const text = (v: unknown, max: number): string | null => {
  if (typeof v !== "string") return null;
  const t = v.replace(/\s+/g, " ").trim().slice(0, max);
  return t || null;
};

/** Keep only a phone's digits and a leading +; null when it can't be dialed. */
export function phoneDigits(p: string | null | undefined): string | null {
  if (!p) return null;
  const plus = p.trim().startsWith("+");
  const d = p.replace(/[^\d]/g, "");
  if (d.length < 7 || d.length > 15) return null;
  return (plus ? "+" : "") + d;
}

/** "4155550123" → "(415) 555-0123"; anything else is shown as typed. */
export function prettyPhone(p: string | null | undefined): string {
  if (!p) return "";
  const d = p.replace(/[^\d]/g, "");
  const us = d.length === 11 && d.startsWith("1") ? d.slice(1) : d;
  return us.length === 10 ? `(${us.slice(0, 3)}) ${us.slice(3, 6)}-${us.slice(6)}` : p.trim();
}

export const telHref = (p: string | null | undefined) => {
  const d = phoneDigits(p);
  return d ? `tel:${d}` : null;
};

const safeUrl = (v: unknown): string | null => {
  const t = text(v, 300);
  if (!t) return null;
  const withScheme = /^https?:\/\//i.test(t) ? t : `https://${t}`;
  try {
    const u = new URL(withScheme);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
};

/** A contact from a form or the API, cleaned; null without a name. */
export function cleanContact(raw: unknown): CareContact | null {
  const x = (raw ?? {}) as Record<string, unknown>;
  const name = text(x.name, 80);
  if (!name) return null;
  const role = CARE_ROLES.some((r) => r.id === x.role) ? (x.role as CareRole) : "other";
  const email = text(x.email, 120);
  return {
    ...(typeof x.id === "number" && Number.isInteger(x.id) && x.id > 0 ? { id: x.id } : {}),
    name,
    role,
    practice: text(x.practice, 120),
    phone: text(x.phone, 40),
    email: email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null,
    portalUrl: safeUrl(x.portalUrl),
    notes: text(x.notes, 500),
  };
}

/** Who to call to book prenatal visits and tests: the front desk first, then the OB or midwife. */
export function bookingContact(contacts: CareContact[]): CareContact | null {
  const dialable = contacts.filter((c) => phoneDigits(c.phone));
  return dialable.find((c) => c.role === "office") ?? dialable.find((c) => c.role === "ob") ?? null;
}

export interface CallToMake {
  id: string;
  /** "Book the anatomy scan" */
  title: string;
  /** "Weeks 18–22 · Jan 30 – Feb 27" style data for the screen to word. */
  item: ComingItem;
  /** "now": the window is open; "soon": it opens within LEAD_DAYS. */
  when: "now" | "soon";
  contact: CareContact | null;
}

/** How far ahead a window shows up as a call: most practices book a few weeks out. */
export const LEAD_DAYS = 21;

/**
 * The calls to make: every prenatal visit or test window that's open or opens within three weeks and
 * isn't booked yet. Booking it (on What's coming) is what clears it, so there's nothing else to tick.
 * Optional tests are left out; they're a conversation with the doctor first, not a call.
 */
export function callsToMake(preg: Pregnancy, contacts: CareContact[], today: string): CallToMake[] {
  const contact = bookingContact(contacts);
  return whatsComing(preg, today)
    .filter((i) => i.kind === "window" && !i.past && !i.optional && i.days <= LEAD_DAYS)
    .map((i) => ({
      id: i.id,
      title: callTitle(i),
      item: i,
      when: i.days <= 0 ? ("now" as const) : ("soon" as const),
      contact,
    }));
}

/** "Book the anatomy scan"; the recurring visits are set up rather than booked. */
function callTitle(i: ComingItem): string {
  const short = i.sched ? SHORT[i.sched] : null;
  if (i.sched === "every2" || i.sched === "weekly") return `Set up ${short}`;
  return short ? `Book the ${short}` : `Book ${i.title}`;
}
