export type Flow = "none" | "spotting" | "light" | "medium" | "heavy";
export type Mucus = "dry" | "sticky" | "creamy" | "watery" | "egg_white";
export type LhLevel = "low" | "high" | "peak";
export type PregnancyTest = "negative" | "positive" | "faint";

export interface DayLog {
  date: string; // YYYY-MM-DD
  flow?: Flow | null;
  intercourse?: boolean | null;
  symptoms?: string[] | null;
  mood?: string | null;
  cervical_mucus?: Mucus | null;
  bbt?: number | null;
  pregnancy_test?: PregnancyTest | null;
  /** Marked as the day of ovulation (e.g. Premom's "Confirmed Ovulation"). */
  ovulation?: boolean | null;
  notes?: string | null;
  /** Pregnancy-only fields (nausea, bleeding, blood pressure...). */
  preg?: PregLog | null;
  source?: string | null;
}

export type Nausea = "none" | "mild" | "moderate" | "severe";
export type PregBleeding = "none" | "spotting" | "light" | "heavy";
export type PregPain = "none" | "mild" | "strong";

/** What a pregnant user logs for a day. Every field is optional. */
export interface PregLog {
  nausea?: Nausea | null;
  vomits?: number | null;
  bleeding?: PregBleeding | null;
  pain?: PregPain | null;
  painOneSided?: boolean | null;
  /** Pounds. */
  weight?: number | null;
  bpSys?: number | null;
  bpDia?: number | null;
  /** °F. */
  temp?: number | null;
  /** The prenatal taken (the morning part, when it's split across the day). */
  prenatal?: boolean | null;
  /** The evening part of a split prenatal routine taken. */
  prenatalPm?: boolean | null;
  /** Glasses of water. */
  water?: number | null;
  /** Minutes it took to feel 10 movements (from 28 weeks). */
  kicks?: number | null;
  /** Contractions in the last hour (from 28 weeks). */
  contractions?: number | null;
  leaking?: boolean | null;
  meds?: string | null;
}

export interface PregQuestion {
  id: string;
  text: string;
  created: string;
  done?: string | null;
}

export interface Appointment {
  id: string;
  date: string;
  title: string;
  notes?: string | null;
  /** "09:30", when known. */
  time?: string | null;
  place?: string | null;
  /** Which item of the standard schedule this is (shared/pregnancy.ts SCHEDULE ids), when known. */
  kind?: string | null;
}

export interface Pregnancy {
  positiveTestDate: string;
  /** First day of the last period. */
  lmp: string;
  dueDate: string;
  dueDateSource: "lmp" | "ovulation" | "doctor" | "scan";
  /** The scan that set the due date, when dueDateSource is "scan". */
  datedBy?: string | null;
  ended?: { date: string; reason: "birth" | "loss" | "other" } | null;
  questions: PregQuestion[];
  appointments: Appointment[];
  /** Ultrasound results, oldest first. See shared/scans.ts. */
  scans?: Scan[];
  /**
   * Which timeline Today follows: "dates" (the medical one, from the last period or the due date)
   * or "body" (where development measured on the scans). See bodyTimeline in shared/scans.ts.
   */
  timeline?: "dates" | "body" | null;
  /** The ovulation day the due date was set from, when dueDateSource is "ovulation" and it was entered by hand. */
  ovulationDate?: string | null;
  /** Warning cards she's told her doctor about: flag id → the latest logged day that covers. Urgent ones never count. */
  handled?: Record<string, string> | null;
  /** First names, so the partner view can say "How Kylee is doing" instead of guessing pronouns. */
  momName?: string | null;
  partnerName?: string | null;
}

/**
 * One ultrasound, as reported. Every field is optional: early scans have a sac, yolk sac and
 * crown-to-rump length; later ones have head, belly and thigh measurements and an estimated weight.
 * Lengths in mm, heart rate in bpm, weight in grams.
 */
export interface Scan {
  id: string;
  date: string;
  /** Mean gestational sac diameter (the average of its three dimensions). */
  msd?: number | null;
  yolkSac?: number | null;
  crl?: number | null;
  fhr?: number | null;
  /** Nuchal translucency (11–14 weeks). */
  nt?: number | null;
  bpd?: number | null;
  hc?: number | null;
  ac?: number | null;
  fl?: number | null;
  efw?: number | null;
  efwPercentile?: number | null;
  /** What was seen. null = not mentioned. */
  intrauterine?: boolean | null;
  yolkSacSeen?: boolean | null;
  embryoSeen?: boolean | null;
  heartbeatSeen?: boolean | null;
  babies?: number | null;
  /** Gestational age and due date as printed on the report, if any (total days / YYYY-MM-DD). */
  reportedDays?: number | null;
  reportedDue?: string | null;
  /** The plan the report gives, e.g. "Recheck in 12 days". */
  followUp?: string | null;
  notes?: string | null;
}

/** An answer to the daily question, kept as a keepsake. Each of you has one per day. */
export interface JournalEntry {
  date: string;
  author?: "me" | "partner";
  prompt: string;
  answer: string;
  /** The other person answered this day, but you haven't yet: no question or answer is sent. */
  locked?: boolean;
}

/** One bump photo per pregnancy week. The image itself is fetched separately. */
export interface BumpPhoto {
  week: number;
  date: string;
}

export interface LhTest {
  id?: number;
  date: string; // YYYY-MM-DD (local day the test was taken)
  taken_at?: string | null; // ISO timestamp if known
  ratio: number | null;
  level: LhLevel;
  ai_ratio?: number | null;
  ai_level?: LhLevel | null;
  has_photo?: boolean;
  source?: string | null;
}

export interface Settings {
  cycleLength: number;
  lutealLength: number;
  periodLength: number;
  ttc: boolean;
  /** YYYY-MM-DD you started trying to conceive, if set. */
  ttcSince?: string | null;
  /** 35 or older: doctors suggest a check-up after 6 months of trying instead of 12. */
  over35?: boolean;
  /** Set once a positive test is confirmed. Bloom switches to pregnancy mode while it's active. */
  pregnancy?: Pregnancy | null;
  /**
   * Things to skip from ovulation until the next period ("protect the wait"). Shown on Today
   * from ovulation day on, and known to Ask and the daily line.
   */
  waitList?: string[];
  /** Hide the day-by-day DPO countdown during the two-week wait (on by default). */
  quietWait?: boolean;
  /** First names, used outside pregnancy too (the partner's view says "How Kylee is doing"). */
  names?: { me?: string | null; partner?: string | null } | null;
  /** Months between DEXA scans, for the "next scan" reminder (paused in pregnancy). 0 = no reminder. */
  dexaEveryMonths?: number;
  /** Height in inches, for BMI and the pregnancy weight-gain range. */
  heightIn?: number | null;
}

/** First names: Settings first, then the ones saved with a pregnancy. Empty when not set. */
export function namesOf(s: Settings): { me: string; partner: string } {
  return {
    me: (s.names?.me ?? s.pregnancy?.momName ?? "").trim(),
    partner: (s.names?.partner ?? s.pregnancy?.partnerName ?? "").trim(),
  };
}

export const DEFAULT_WAIT_LIST = [
  "No alcohol",
  "No hot yoga or sauna",
  "Acetaminophen (Tylenol) in place of ibuprofen",
  "No Beam Dream",
  "No pimecrolimus",
];

export const DEFAULT_SETTINGS: Settings = {
  cycleLength: 28,
  lutealLength: 14,
  periodLength: 5,
  ttc: true,
  ttcSince: null,
  over35: false,
  pregnancy: null,
  waitList: DEFAULT_WAIT_LIST,
  quietWait: true,
  dexaEveryMonths: 3,
};

/** What an importer (or the AI extractor) produces before anything is saved. */
export interface ImportBundle {
  dayLogs: DayLog[];
  lhTests: LhTest[];
  warnings: string[];
}
