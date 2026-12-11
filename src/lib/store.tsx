import { createContext, startTransition, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { buildModel, type CycleModel } from "../../shared/cycle";
import { DEFAULT_SETTINGS, type DayLog, type LhTest, type Settings } from "../../shared/types";
import type { WearableDay } from "../../shared/wearable";
import { api, AuthError, type AuthStatus, type Evidence, type LabResult, type OuraStatus, type Role, type TargetsView } from "./api";
import type { Combo, Food, Meal } from "../../shared/food";
import type { Tag } from "../../shared/tags";
import type { Prediction, PredictionHistoryItem } from "../../shared/prediction";
import { localToday } from "../../shared/dates";
import { goalState, type Goal, type GoalState } from "../../shared/goals";
import { fatFreeLb, weightSummary, type BodyScan, type WeightEntry, type WeightSummary } from "../../shared/body";
import type { ActivityGoal, Workout } from "../../shared/workouts";
import { activePregnancy } from "../../shared/pregnancy";
import { clearSnapshot, readSnapshot, writeSnapshot } from "./snapshot";

interface Store {
  loading: boolean;
  authed: boolean | null;
  aiEnabled: boolean;
  /** Whose login this is. The partner's phone gets its own Today and can't change logs or settings. */
  role: Role;
  auth: AuthStatus | null;
  refreshAuth: () => Promise<void>;
  dayLogs: DayLog[];
  lhTests: LhTest[];
  /** Nightly Oura numbers (empty until Oura is connected). */
  wearable: WearableDay[];
  oura: OuraStatus | null;
  evidence: Evidence[];
  labs: LabResult[];
  /** Today's prediction (null while loading) and its history, newest first. */
  prediction: Prediction | null;
  predictionHistory: PredictionHistoryItem[];
  predicting: boolean;
  /** Re-predict now (after new evidence). The server only re-runs when the evidence changed. */
  refreshPrediction: () => Promise<void>;
  /** Pull the latest nights from Oura if the last sync is more than a few hours old. */
  syncOura: (force?: boolean) => Promise<void>;
  settings: Settings;
  /** Ranked goals (main account only; null for the partner or before they load). */
  goals: Goal[] | null;
  setGoals: (g: Goal[]) => Promise<void>;
  /** Today's goal modes and limits from shared/goals.ts. Null without goals. */
  goalInfo: GoalState | null;
  /** Weigh-ins, DEXA scans, workouts and movement goals (empty for the partner). */
  weights: WeightEntry[];
  scans: BodyScan[];
  workouts: Workout[];
  activityGoals: ActivityGoal[];
  /** Food (empty for the partner) and today's targets (null until loaded, or for the partner). */
  meals: Meal[];
  tags: Tag[];
  /** Log a tag (or several taps of one) and show it at once. */
  addTag: (t: Tag) => Promise<void>;
  removeTag: (id: number) => Promise<void>;
  foods: Food[];
  combos: Combo[];
  targets: TargetsView | null;
  setTargets: (t: TargetsView) => void;
  /** Latest weight, 7-day average and weekly rate as of today. */
  weight: WeightSummary;
  model: CycleModel;
  byDate: Map<string, DayLog>;
  reload: () => Promise<void>;
  saveDay: (log: DayLog) => Promise<void>;
  setSettings: (s: Settings) => Promise<void>;
  setAuthed: (v: boolean) => void;
}

const Ctx = createContext<Store | null>(null);

type DataPayload = Awaited<ReturnType<typeof api.data>>;

/** What's saved on the phone between opens (see snapshot.ts). */
interface SavedState {
  auth: AuthStatus;
  data: DataPayload;
  settings: Settings;
  goals: Goal[] | null;
  targets: TargetsView | null;
  prediction: Prediction | null;
  predictionHistory: PredictionHistoryItem[];
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [aiEnabled, setAi] = useState(false);
  const [auth, setAuth] = useState<AuthStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [dayLogs, setDayLogs] = useState<DayLog[]>([]);
  const [lhTests, setLhTests] = useState<LhTest[]>([]);
  const [wearable, setWearable] = useState<WearableDay[]>([]);
  const [oura, setOura] = useState<OuraStatus | null>(null);
  const [evidence, setEvidence] = useState<Evidence[]>([]);
  const [labs, setLabs] = useState<LabResult[]>([]);
  const [prediction, setPrediction] = useState<Prediction | null>(null);
  const [predictionHistory, setPredictionHistory] = useState<PredictionHistoryItem[]>([]);
  const [predicting, setPredicting] = useState(false);
  const [settings, setSettingsState] = useState<Settings>(DEFAULT_SETTINGS);
  const [goals, setGoalsState] = useState<Goal[] | null>(null);
  const [weights, setWeights] = useState<WeightEntry[]>([]);
  const [scans, setScans] = useState<BodyScan[]>([]);
  const [workouts, setWorkouts] = useState<Workout[]>([]);
  const [activityGoals, setActivityGoals] = useState<ActivityGoal[]>([]);
  const [meals, setMeals] = useState<Meal[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [foods, setFoods] = useState<Food[]>([]);
  const [combos, setCombos] = useState<Combo[]>([]);
  const [targets, setTargets] = useState<TargetsView | null>(null);

  /** Put a full load (from the server, or the copy saved on this phone) into state. */
  const apply = useCallback((d: DataPayload, s: Settings, g: Goal[] | null) => {
    setGoalsState(g);
    setDayLogs(d.dayLogs);
    setLhTests(d.lhTests);
    setWearable(d.wearable ?? []);
    setOura(d.oura ?? null);
    setEvidence(d.evidence ?? []);
    setLabs(d.labs ?? []);
    setWeights(d.weights ?? []);
    setScans(d.scans ?? []);
    setWorkouts(d.workouts ?? []);
    setActivityGoals(d.activityGoals ?? []);
    setMeals(d.meals ?? []);
    setTags(d.tags ?? []);
    setFoods(d.foods ?? []);
    setCombos(d.combos ?? []);
    setSettingsState(s);
  }, []);

  /** Set once the server has answered, so a slower read of the saved copy can't overwrite fresh data. */
  const fresh = useRef(false);

  const reload = useCallback(async () => {
    try {
      // Goals are the main account's alone: the partner's request is refused, so they stay null.
      const [d, s, g] = await Promise.all([api.data(), api.settings(), api.goals().catch((e) => {
        if (e instanceof AuthError) throw e;
        return null;
      })]);
      fresh.current = true;
      apply(d, s.settings, g?.goals ?? null);
      // Targets are recomputed by the server on every read (main account only).
      if (g) api.targets().then(setTargets).catch(() => {});
      setAuthed(true);
    } catch (e) {
      if (e instanceof AuthError) {
        fresh.current = true;
        setAuthed(false);
        clearSnapshot();
      } else throw e;
    } finally {
      setLoading(false);
    }
  }, [apply]);

  const refreshAuth = useCallback(async () => {
    const s = await api.status();
    setAuth(s);
    setAi(s.ai);
  }, []);

  // Opening: draw at once from the copy saved on this phone (if there is one), and at the same time ask
  // the server for the login and the data in one round (not one after the other), then swap in fresh.
  useEffect(() => {
    readSnapshot<SavedState>().then((snap) => {
      if (!snap || fresh.current) return;
      apply(snap.data, snap.settings, snap.goals);
      setTargets(snap.targets);
      setPrediction(snap.prediction);
      setPredictionHistory(snap.predictionHistory);
      setAuth(snap.auth);
      setAi(snap.auth.ai);
      setAuthed(true);
      setLoading(false);
    });
    api
      .status()
      .then((s) => {
        setAuth(s);
        setAi(s.ai);
        if (!s.authed) {
          fresh.current = true;
          setAuthed(false);
          setLoading(false);
          clearSnapshot();
        }
      })
      .catch(() => {});
    reload().catch(() => {
      // Offline or the server is down: keep the saved copy if one was drawn, else show the login.
      if (!fresh.current) readSnapshot<SavedState>().then((snap) => { if (!snap) { setAuthed(false); setLoading(false); } });
    });
  }, [reload, apply]);

  const saveDay = useCallback(async (log: DayLog) => {
    // Optimistic: update locally first so taps feel instant.
    setDayLogs((prev) => {
      const rest = prev.filter((d) => d.date !== log.date);
      return [...rest, { ...log, source: "manual" }].sort((a, b) => a.date.localeCompare(b.date));
    });
    await api.saveDay(log);
  }, []);

  const syncOura = useCallback(async (force = false) => {
    if (!oura?.connected || !oura.configured) return;
    // Oura's day moves while she does: pull it again after 20 minutes, then refresh the day's target.
    const stale = !oura.lastSync || Date.now() - Date.parse(oura.lastSync) > 20 * 60_000;
    if (!force && !stale) return;
    const r = await api.ouraSync();
    setOura(r.oura);
    if (r.saved) {
      const d = await api.data();
      setWearable(d.wearable ?? []);
      setWorkouts(d.workouts ?? []);
      setTags(d.tags ?? []);
    }
    if (goals) api.targets().then(setTargets).catch(() => {});
  }, [oura, goals]);

  const refreshPrediction = useCallback(async () => {
    setPredicting(true);
    try {
      const r = await api.predict(localToday());
      setPrediction(r.prediction);
      setPredictionHistory(r.history);
    } catch {
      // Keep showing the last one; Today falls back to the engine's view.
    } finally {
      setPredicting(false);
    }
  }, []);

  const addTag = useCallback(async (t: Tag) => {
    const r = await api.addTag(t);
    setTags((cur) => (r.merged ? cur.map((x) => (x.id === r.tag.id ? r.tag : x)) : [...cur, r.tag]));
  }, []);
  const removeTag = useCallback(async (id: number) => {
    setTags((cur) => cur.filter((x) => x.id !== id));
    await api.deleteTag(id);
  }, []);

  const setSettings = useCallback(async (s: Settings) => {
    const r = await api.saveSettings(s);
    setSettingsState(r.settings);
  }, []);

  const setGoals = useCallback(async (g: Goal[]) => {
    const r = await api.saveGoals(g);
    setGoalsState(r.goals);
  }, []);

  // Main account: every hour while Bloom is open (and on coming back to it after 15 minutes), pull the
  // latest from Oura and reload, so today's target follows the day's movement.
  const syncRef = useRef(syncOura);
  syncRef.current = syncOura;
  useEffect(() => {
    if (!goals) return;
    let last = Date.now();
    const refresh = async () => {
      last = Date.now();
      await syncRef.current(true).catch(() => {});
      await reload().catch(() => {});
    };
    const timer = setInterval(refresh, 60 * 60_000);
    const onShow = () => { if (document.visibilityState === "visible" && Date.now() - last > 15 * 60_000) refresh(); };
    document.addEventListener("visibilitychange", onShow);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", onShow); };
  }, [!!goals, reload]);

  // Keep the phone's copy current, so the next open shows what she last saw (her taps included).
  useEffect(() => {
    if (!authed || !auth?.authed || !fresh.current) return;
    const t = setTimeout(() => {
      writeSnapshot<SavedState>({
        auth,
        data: { dayLogs, lhTests, wearable, oura: oura ?? undefined, evidence, labs, weights, scans, workouts, activityGoals, meals, tags, foods, combos },
        settings,
        goals,
        targets,
        prediction,
        predictionHistory,
      });
    }, 800);
    return () => clearTimeout(t);
  }, [authed, auth, dayLogs, lhTests, wearable, oura, evidence, labs, weights, scans, workouts, activityGoals, meals, tags, foods, combos, settings, goals, targets, prediction, predictionHistory]);

  const model = useMemo(() => buildModel(dayLogs, lhTests, settings, wearable), [dayLogs, lhTests, settings, wearable]);
  const today = localToday();
  const weight = useMemo(() => weightSummary(weights, today), [weights, today]);
  // The goal engine gets the trend (never one day's number) and lean mass from the latest DEXA.
  // In pregnancy the floors stay, but a pre-pregnancy scan says nothing useful about lean mass now.
  const goalInfo = useMemo(() => {
    if (!goals) return null;
    const scan = scans.at(-1);
    const body = {
      weightLb: weight.avg,
      lossRateLbPerWeek: weight.rate,
      leanLb: scan && !activePregnancy(settings) ? fatFreeLb(scan) : null,
    };
    return goalState({ goals, settings, model, logs: dayLogs, today, body, prediction: prediction?.date === today ? prediction : null });
  }, [goals, settings, model, dayLogs, today, prediction, weight, scans]);
  const byDate = useMemo(() => new Map(dayLogs.map((d) => [d.date, d])), [dayLogs]);

  const value: Store = {
    loading,
    authed,
    aiEnabled,
    role: auth?.role ?? "me",
    auth,
    refreshAuth,
    dayLogs,
    lhTests,
    wearable,
    oura,
    syncOura,
    evidence,
    labs,
    prediction,
    predictionHistory,
    predicting,
    refreshPrediction,
    settings,
    goals,
    setGoals,
    goalInfo,
    weights,
    scans,
    workouts,
    activityGoals,
    meals,
    tags,
    addTag,
    removeTag,
    foods,
    combos,
    targets,
    setTargets,
    weight,
    model,
    byDate,
    reload,
    saveDay,
    setSettings,
    setAuthed: (v) => {
      setAuthed(v);
      if (v) {
        refreshAuth();
        reload();
      } else {
        setAuth(null);
        setGoalsState(null);
        clearSnapshot();
      }
    },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error("useStore outside provider");
  return s;
}

/** Tiny hash router: #/today, #/calendar, #/day/2026-10-01, ... */
export function useRoute(): [string[], (path: string) => void] {
  const read = () => (window.location.hash.replace(/^#\/?/, "") || "today").split("/");
  const [parts, setParts] = useState(read);
  useEffect(() => {
    // A transition: the current page stays up until the next one (and its code) is ready, instead of
    // flashing a spinner in between.
    const on = () => {
      startTransition(() => setParts(read()));
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return [parts, (path: string) => (window.location.hash = `#/${path}`)];
}
