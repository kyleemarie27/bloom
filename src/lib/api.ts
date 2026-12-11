import type { Tag } from "../../shared/tags";
import type { DayEntry } from "../../shared/dayEntry";
import type { WearableDay } from "../../shared/wearable";
import type { DuelDay, DuelPicks, DuelQuiz, DuelScores } from "../../shared/duel";
import type { Prediction, PredictionHistoryItem } from "../../shared/prediction";
import type { EvidenceItem, LabRow } from "../../shared/labs";
import type { Goal } from "../../shared/goals";
import type { CareContact } from "../../shared/care";
import type { BodyScan, WeightEntry } from "../../shared/body";
import type { ActivityGoal, Workout } from "../../shared/workouts";
import type { Combo, Food, Meal, MealItem, MealSlot } from "../../shared/food";
import type { Proposal, TargetRow } from "../../shared/targets";
import { localToday } from "../../shared/dates";

/** Where she tapped the control and test lines on the (resized) photo. */
export interface StripTaps { c: { x: number; y: number }; t: { x: number; y: number } }

export interface Evidence { id: number; date: string; kind: string; text: string; source: string; createdAt: string }
export interface LabResult {
  id: number; date: string; panel: string | null; test: string; valueNum: number | null; valueText: string | null;
  unit: string | null; refLow: number | null; refHigh: number | null; flag: "low" | "high" | null; status: "final" | "pending"; source: string;
}
import type { BumpPhoto, DayLog, ImportBundle, JournalEntry, LhLevel, LhTest, Scan, Settings } from "../../shared/types";

export class AuthError extends Error {}

/** Which login this is: the main account ("me") or the partner's. */
export type Role = "me" | "partner";

export interface AuthStatus {
  authed: boolean;
  role: Role | null;
  ai: boolean;
  /** Still logged in with the setup password from Vercel; time to pick a personal one. */
  setup: boolean;
  /** A partner login exists. */
  partner: boolean;
}

/** A signed-in device, for Settings. */
export interface SignedIn {
  id: string;
  role: Role;
  label: string | null;
  created_at: string;
  last_seen: string;
  current: boolean;
}

/** Today's targets, their recent history, and the weekly review (Phase 2). */
export interface TargetsView {
  today: (TargetRow & { changedAt: string }) | null;
  history: (Omit<TargetRow, "inputs"> & { changedAt: string; outKcal: number })[];
  review: { madeAt: string; date: string; proposal: Proposal; clamped: string[]; status: "pending" | "applied" | "accepted" | "dismissed" } | null;
  reviewDue: boolean;
}
export interface MealRead { items: MealItem[]; slot: MealSlot | null; warnings: string[] }

export interface HealthKeyStatus { set: boolean; createdAt?: string; lastUsed?: string | null; lastCount?: number | null }

async function call<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...rest } = init;
  // The phone's date and UTC offset: the server runs on UTC, but "today" is hers.
  const local = { "x-bloom-today": localToday(), "x-bloom-offset": String(-new Date().getTimezoneOffset()) };
  const res = await fetch(`/api/${path}`, {
    credentials: "same-origin",
    ...rest,
    headers: json !== undefined ? { "Content-Type": "application/json", ...local, ...rest.headers } : { ...local, ...rest.headers },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  if (res.status === 401 && path !== "auth") throw new AuthError("Please log in.");
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data as T;
}

/** What the server sends for today's duel (right answers only once you've played). */
export interface DuelState {
  day: Omit<DuelDay, "quiz"> & { quiz: (Omit<DuelQuiz, "answer" | "explain"> & { answer?: number; explain?: string })[] };
  mine: DuelPicks | null;
  theirs: DuelPicks | null;
  theyPlayed: boolean;
  scores: DuelScores;
}

export interface OuraStatus {
  configured: boolean;
  connected: boolean;
  lastSync: string | null;
  lastError: string | null;
  redirectUri: string;
  /** This sign-in can read workouts (false: reconnect once). */
  workouts?: boolean;
  /** This sign-in can read meditation sessions (false: reconnect once). */
  sessions?: boolean;
  /** Oura refused these on the last sync though Bloom asked: a box left unticked on Oura's screen. */
  refused?: string[];
  /** The scopes Oura granted at the last sign-in, as Oura wrote them. */
  granted?: string | null;
  /** What the last sync got back from Oura, per part. */
  counts?: Record<string, number> | null;
}

export interface LhReading {
  readable: boolean;
  ratio: number;
  level: LhLevel;
  confidence: "low" | "medium" | "high";
  note: string;
}

export interface ImportBatch {
  id: number;
  source: string;
  created_at: string;
  counts: { newDays?: number; mergedDays?: number; lhTests?: number };
}

export const api = {
  status: () => call<AuthStatus>("auth"),
  login: (password: string) => call<{ ok: true; role: Role; setup: boolean }>("auth", { method: "POST", json: { password } }),
  logout: () => call("auth", { method: "DELETE" }),
  changePassword: (current: string, next: string) => call("auth", { method: "PUT", json: { action: "password", current, next } }),
  setPartnerPassword: (password: string) => call("auth", { method: "PUT", json: { action: "partner", password } }),
  claimPartner: (password: string) => call("auth", { method: "PUT", json: { action: "claim-partner", password } }),
  removePartner: () => call("auth?partner=1", { method: "DELETE" }),
  sessions: () => call<{ sessions: SignedIn[] }>("auth?sessions=1"),
  endSession: (id: string) => call(`auth?session=${encodeURIComponent(id)}`, { method: "DELETE" }),
  logoutOthers: () => call("auth?others=1", { method: "DELETE" }),
  data: () => call<{
    dayLogs: DayLog[]; lhTests: LhTest[]; wearable?: WearableDay[]; oura?: OuraStatus; evidence?: Evidence[]; labs?: LabResult[];
    weights?: WeightEntry[]; scans?: BodyScan[]; workouts?: Workout[]; activityGoals?: ActivityGoal[];
    meals?: Meal[]; foods?: Food[]; combos?: Combo[]; tags?: Tag[];
  }>("logs"),
  addTag: (tag: Tag) => call<{ tag: Tag; merged: boolean }>("body/tags", { method: "POST", json: { tag } }),
  deleteTag: (id: number) => call(`body/tags?id=${id}`, { method: "DELETE" }),
  /** Read the day story (typed or dictated) into meals, tags, workouts and day fields for review. Nothing is saved. */
  readDay: (date: string, text: string) => call<DayEntry>("import-extract", { method: "POST", json: { text, date, fileName: "day story", source: "day" } }),
  /** Save a reviewed day story as one batch (undo in Settings → Import). */
  saveDayStory: (entry: DayEntry) => call<{ ok: true; batchId: number }>("body/day-entry", { method: "POST", json: { entry } }),
  /** Read a dictated or typed meal, or a photo of one, into items for review. Nothing is saved. */
  readMeal: (body: { text?: string; mediaType?: string; data?: string }) =>
    call<MealRead>("import-extract", { method: "POST", json: { ...body, fileName: body.text ? "dictation" : "meal photo", source: "meal" } }),
  /** Read a prenatal or supplement (label photo or typed name) into items for review. Nothing is saved. */
  readSupplement: (body: { text?: string; mediaType?: string; data?: string }) =>
    call<MealRead>("import-extract", { method: "POST", json: { ...body, fileName: body.text ? "typed" : "label photo", source: "supplement" } }),
  saveCombo: (combo: { name: string; slot: MealSlot | null; items: MealItem[]; replace?: boolean }) =>
    call<{ combo: Combo }>("body/combos", { method: "POST", json: combo }),
  saveMeal: (meal: Meal, combo?: string) => call<{ meal: Meal }>("body/meals", { method: "POST", json: { meal, combo } }),
  deleteMeal: (id: number) => call(`body/meals?id=${id}`, { method: "DELETE" }),
  logCombo: (id: number, date: string, slot: MealSlot) => call<{ meal: Meal }>(`body/combos?log=${id}`, { method: "POST", json: { date, slot } }),
  deleteCombo: (id: number) => call(`body/combos?id=${id}`, { method: "DELETE" }),
  targets: () => call<TargetsView>("body/targets"),
  reviewTargets: () => call<TargetsView>("body/targets?review=1", { method: "POST" }),
  acceptReview: () => call<TargetsView>("body/targets?accept=1", { method: "POST" }),
  dismissReview: () => call<TargetsView>("body/targets?dismiss=1", { method: "POST" }),
  addWeight: (date: string, lb: number, takenAt: string | null) => call<{ weight: WeightEntry }>("body/weights", { method: "POST", json: { date, lb, takenAt } }),
  deleteWeight: (id: number) => call(`body/weights?id=${id}`, { method: "DELETE" }),
  /** Read a DEXA report (a BodySpec PDF or a photo) into a scan for review. Nothing is saved. */
  readDexa: (body: { fileName: string; mediaType: string; data: string }) => call<{ scan: BodyScan | null; warnings: string[] }>("import-extract", { method: "POST", json: { ...body, source: "dexa" } }),
  saveScan: (scan: BodyScan, pdf: string | null) => call<{ scan: BodyScan }>("body/scans", { method: "POST", json: { scan, pdf, source: pdf ? "pdf" : "manual" } }),
  deleteScan: (id: number) => call(`body/scans?id=${id}`, { method: "DELETE" }),
  addWorkout: (workout: Workout) => call<{ workout: Workout; merged: boolean }>("body/workouts", { method: "POST", json: { workout } }),
  deleteWorkout: (id: number) => call(`body/workouts?id=${id}`, { method: "DELETE" }),
  saveActivityGoals: (goals: ActivityGoal[]) => call<{ goals: ActivityGoal[] }>("body/activity-goals", { method: "PUT", json: { goals } }),
  predict: (date: string, force = false) => call<{ prediction: Prediction; history: PredictionHistoryItem[]; fresh: boolean }>("daily-note?predict=1", { method: "POST", json: { date, force } }),
  addEvidence: (items: EvidenceItem[], source = "manual") => call<{ saved: number }>("logs?evidence=1", { method: "POST", json: { items: items.map((i) => ({ ...i, source })) } }),
  deleteEvidence: (id: number) => call("logs?evidence=1&id=" + id, { method: "DELETE" }),
  updateEvidence: (id: number, patch: { date?: string; kind?: string; text?: string }) => call("logs?evidence=1&id=" + id, { method: "PATCH", json: patch }),
  saveLabs: (results: LabRow[], source: string) => call<{ saved: number }>("logs?labs=1", { method: "POST", json: { results, source } }),
  deleteLab: (id: number) => call("logs?labs=1&id=" + id, { method: "DELETE" }),
  transcribeLabs: (body: { fileName: string; mediaType: string; data: string }) => call<{ text: string }>("import-extract", { method: "POST", json: { ...body, source: "labs" } }),
  duel: (date: string, context: unknown) => call<DuelState>("memories?duel=1", { method: "POST", json: { date, context } }),
  playDuel: (date: string, picks: DuelPicks) => call<DuelState>("memories?duel=1", { method: "PUT", json: { date, picks } }),
  healthKey: () => call<{ status: HealthKeyStatus }>("body/health-token"),
  newHealthKey: () => call<{ key: string; status: HealthKeyStatus }>("body/health-token", { method: "POST" }),
  removeHealthKey: () => call<{ status: HealthKeyStatus }>("body/health-token", { method: "DELETE" }),
  ouraSync: () => call<{ saved: number | null; oura: OuraStatus }>("oura/sync", { method: "POST" }),
  ouraDisconnect: () => call<{ oura: OuraStatus }>("oura/disconnect", { method: "DELETE" }),
  saveDay: (log: DayLog) => call<{ log: DayLog }>("logs", { method: "PUT", json: { log } }),
  settings: () => call<{ settings: Settings }>("settings"),
  saveSettings: (settings: Settings) => call<{ settings: Settings }>("settings", { method: "PUT", json: { settings } }),
  /** Main account only (the partner gets 403): goals carry weight targets. */
  /** The care team: shared with the partner, who can edit it too (CLAUDE.md rule 4). */
  careContacts: () => call<{ contacts: CareContact[] }>("care"),
  saveContact: (contact: CareContact) => call<{ contact: CareContact }>("care", { method: "POST", json: { contact } }),
  deleteContact: (id: number) => call(`care?id=${id}`, { method: "DELETE" }),
  goals: () => call<{ goals: Goal[] }>("goals"),
  saveGoals: (goals: Goal[]) => call<{ goals: Goal[] }>("goals", { method: "PUT", json: { goals } }),
  analyzeStrip: (image: string) => call<LhReading>("lh-analyze", { method: "POST", json: { image, mediaType: "image/jpeg" } }),
  saveLh: (test: LhTest, photo?: string, extra?: { hash?: string; taps?: StripTaps }) => call<{ test: LhTest }>("lh", { method: "POST", json: { test, photo, ...extra } }),
  lhReference: () => call<{ image: string | null }>("lh?reference=1"),
  saveLhReference: (image: string) => call<{ image: string | null }>("lh?reference=1", { method: "POST", json: { image } }),
  deleteLhReference: () => call<{ image: string | null }>("lh?reference=1", { method: "DELETE" }),
  lhByHash: (hash: string) => call<{ match: { date: string; ratio: number | null; level: LhTest["level"]; ai_ratio: number | null; taps: StripTaps | null } | null }>(`lh?hash=${hash}`),
  deleteLh: (id: number) => call("lh?id=" + id, { method: "DELETE" }),
  dailyNote: (date: string, phase: string, context: unknown, refresh = false) =>
    call<{ line: string; plan?: DayPlan | null }>("daily-note", { method: "POST", json: { date, phase, context, refresh } }),
  deepDive: (date: string, key: string, context: unknown, refresh = false) =>
    call<DeepDive>("deep-dive", { method: "POST", json: { date, key, context, refresh } }),
  memory: () => call<{ facts: Fact[] }>("ask"),
  saveMemory: (facts: Fact[]) => call<{ facts: Fact[] }>("ask", { method: "PUT", json: { facts } }),
  learn: (messages: ChatMsg[]) => call<{ added: string[]; facts: Fact[] }>("ask", { method: "POST", json: { learn: true, messages } }),
  imports: () => call<{ batches: ImportBatch[] }>("import"),
  commitImport: (source: string, bundle: ImportBundle) =>
    call<{ batchId: number; counts: ImportBatch["counts"] }>("import", {
      method: "POST",
      json: { source, dayLogs: bundle.dayLogs, lhTests: bundle.lhTests },
    }),
  undoImport: (id: number) => call("import?id=" + id, { method: "DELETE" }),
  memories: (preg: string) => call<{ entries: JournalEntry[]; photos: BumpPhoto[] }>(`memories?preg=${preg}`),
  saveAnswer: (entry: JournalEntry) => call<{ entry: JournalEntry | null }>("memories", { method: "PUT", json: { entry } }),
  saveBump: (preg: string, week: number, date: string, photo: string) =>
    call<{ photo: BumpPhoto }>("memories", { method: "POST", json: { preg, week, date, photo } }),
  deleteBump: (preg: string, week: number) => call(`memories?preg=${preg}&week=${week}`, { method: "DELETE" }),
  /** Read an ultrasound report (pasted text, a screenshot or a PDF) into a scan. Nothing is saved. */
  readScan: (body: { fileName: string; mediaType: string; data?: string; text?: string; date?: string }, signal?: AbortSignal) =>
    call<{ scan: Scan | null; warnings: string[] }>("import-extract", { method: "POST", json: { ...body, source: "scan" }, signal }),
  extract: (body: { fileName: string; mediaType: string; data?: string; text?: string; source: string }) =>
    call<ImportBundle>("import-extract", { method: "POST", json: body }),
};

/** Where a bump photo is served from. The date makes a replaced photo a new URL, so caching stays safe. */
export const bumpUrl = (preg: string, p: BumpPhoto) => `/api/memories?preg=${preg}&week=${p.week}&v=${p.date}`;

/** Today's plan in pregnancy mode, written by AI with the daily line. */
export interface DayPlan {
  todos: { t: string; why: string }[];
  partner: { t: string; why: string } | null;
  ask: string[];
}

export interface DeepDive {
  title: string;
  minutes: number;
  opener?: string;
  sections: { heading: string; body: string }[];
  takeaways: string[];
  signoff?: string;
  tomorrow?: string;
}

/** Something Bloom remembers about you from chat. */
export interface Fact {
  id: string;
  text: string;
  added: string;
}

export interface ChatMsg {
  role: "user" | "assistant";
  content: string;
}

/** Ask Bloom: streams the answer, calling onText with the full text so far. */
export async function askBloom(messages: ChatMsg[], context: unknown, onText: (text: string) => void, signal?: AbortSignal) {
  const res = await fetch("/api/ask", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages, context }),
    signal,
  });
  if (res.status === 401) throw new AuthError("Please log in.");
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error ?? `Request failed (${res.status})`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
    onText(text);
  }
  return text;
}

/** Resize a photo in the browser to a JPEG data URL (keeps uploads small and fast). */
export async function resizeImage(file: File, maxSide = 1280, quality = 0.82): Promise<string> {
  const img = await decodeImage(file);
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext("2d")!.drawImage(img.source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", quality);
}

/** createImageBitmap where it works, else an <img> (older iPhones, some HEIC photos). */
async function decodeImage(file: File): Promise<{ source: CanvasImageSource; width: number; height: number }> {
  try {
    const b = await createImageBitmap(file);
    return { source: b, width: b.width, height: b.height };
  } catch {
    const url = URL.createObjectURL(file);
    try {
      const el = new Image();
      el.src = url;
      await el.decode();
      return { source: el, width: el.naturalWidth, height: el.naturalHeight };
    } catch {
      throw new Error("Bloom couldn't open that photo. Try another, or take a screenshot of it and use that.");
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

/** Why the phone's speech-to-text stopped, in plain words, or "" when it just ended normally. */
export function dictationError(code: string): string {
  if (code === "no-speech" || code === "aborted") return "";
  if (code === "not-allowed" || code === "service-not-allowed")
    return "Your phone didn't let Bloom use the mic. Type it instead, or tap the mic on your keyboard to talk.";
  return "The mic stopped. Type it instead, or tap the mic on your keyboard to talk.";
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}
