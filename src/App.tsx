import { lazy, Suspense, useEffect } from "react";
import { localToday } from "../shared/dates";
import { activePregnancy } from "../shared/pregnancy";
import { useRoute, useStore } from "./lib/store";
import { LoginPage } from "./pages/Login";
import { PartnerToday } from "./pages/PartnerToday";
import { PartnerCycleToday } from "./pages/PartnerCycleToday";
import { TodayPage } from "./pages/Today";
import { WhoPage } from "./pages/WhoPage";
import { TodayRead } from "./components/DeepDive";
import { shouldAskViewer } from "./lib/viewer";

// Today ships with the app; every other page loads the first time it's opened (and is cached after),
// so the first screen isn't waiting on code for screens she hasn't opened.
const PAGES = [
  () => import("./components/AskBloom"), () => import("./pages/Calendar"), () => import("./pages/DayPage"),
  () => import("./pages/DoctorPage"), () => import("./pages/FoodPage"), () => import("./pages/Import"),
  () => import("./pages/Insights"), () => import("./pages/MemoriesPage"), () => import("./pages/Settings"),
  () => import("./pages/WeeksPage"), () => import("./pages/ComingPage"),
];
const lazyPage = <K extends string>(load: () => Promise<Record<K, React.ComponentType<any>>>, name: K) =>
  lazy(() => load().then((m) => ({ default: m[name] })));
const AskPage = lazyPage(() => import("./components/AskBloom"), "AskPage");
const CalendarPage = lazyPage(() => import("./pages/Calendar"), "CalendarPage");
const DayPage = lazyPage(() => import("./pages/DayPage"), "DayPage");
const DoctorPage = lazyPage(() => import("./pages/DoctorPage"), "DoctorPage");
const FoodPage = lazyPage(() => import("./pages/FoodPage"), "FoodPage");
const ImportPage = lazyPage(() => import("./pages/Import"), "ImportPage");
const InsightsPage = lazyPage(() => import("./pages/Insights"), "InsightsPage");
const MemoriesPage = lazyPage(() => import("./pages/MemoriesPage"), "MemoriesPage");
const SettingsPage = lazyPage(() => import("./pages/Settings"), "SettingsPage");
const WeekPage = lazyPage(() => import("./pages/WeeksPage"), "WeekPage");
const WeeksPage = lazyPage(() => import("./pages/WeeksPage"), "WeeksPage");
const ComingPage = lazyPage(() => import("./pages/ComingPage"), "ComingPage");

export function App() {
  const { loading, authed, settings, role, auth } = useStore();
  const [route] = useRoute();
  // Once Today is up, fetch the other pages' code quietly, so the first tap into any of them is instant.
  useEffect(() => {
    if (!authed) return;
    const t = setTimeout(() => PAGES.forEach((load) => load().catch(() => {})), 1200);
    return () => clearTimeout(t);
  }, [authed]);

  if (loading || authed === null) {
    return <div className="main center muted" style={{ paddingTop: "30vh" }}><span className="spin" /></div>;
  }
  if (!authed) return <LoginPage />;

  const [page, arg] = route;
  const today = localToday();
  const pregnant = !!activePregnancy(settings);
  // The partner's phone: a Today written for them, and no Log tab (logging is the main account's).
  const partner = role === "partner";
  if (pregnant && auth?.setup && shouldAskViewer()) return <div className="app pregnant"><main className="main"><WhoPage /></main></div>;
  const link = (href: string, label: string, active: boolean) => (
    <a href={`#/${href}`} className={active ? "active" : ""} aria-current={active ? "page" : undefined}>
      <span>{label}</span>
    </a>
  );
  // Today (and the partner's) opens with the dark ring at the very top, edge to edge.
  const OTHER = ["calendar", "day", "insights", "food", "settings", "import", "weeks", "week", "doctor", "ask", "memories", "read"];
  const isToday = !OTHER.includes(page ?? "");

  return (
    <div className={`app${pregnant ? " pregnant" : ""}`}>
      <nav className="nav" aria-label="Main">
        <div className="brand">Bloom</div>
        {link("today", "Today", page === "today" || page === "settings" || page === "import" || page === "read")}
        {pregnant ? link("weeks", "Weeks", page === "weeks" || page === "week" || page === "calendar")
          : link("calendar", "Calendar", page === "calendar")}
        {!partner && (
          <a href={`#/day/${today}`} className={`seal${page === "day" || page === "food" ? " active" : ""}`} aria-label="Log" aria-current={page === "day" ? "page" : undefined}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" aria-hidden><path d="M12 5v14M5 12h14" /></svg>
            <span className="seal-label">Log</span>
          </a>
        )}
        {!partner && link("insights", "Notes", page === "insights")}
        {partner && pregnant && link("doctor", "Doctor", page === "doctor")}
        {link("ask", "Ask", page === "ask")}
      </nav>
      <main className={`main${isToday ? " main-today" : ""}`}>
        <Suspense fallback={<div className="center muted" style={{ paddingTop: "20vh" }}><span className="spin" /></div>}>
        {page === "calendar" ? <CalendarPage view={arg} />
          : page === "day" ? <DayPage date={arg ?? today} />
          : page === "insights" ? <InsightsPage />
          : page === "food" && !partner ? <FoodPage date={arg} />
          : page === "settings" ? <SettingsPage focus={arg} />
          : page === "import" ? <ImportPage />
          : page === "weeks" ? (arg === "all" ? <WeeksPage /> : <ComingPage />)
          : page === "week" ? <WeekPage week={Number(arg)} tab={route[2]} />
          : page === "read" ? <TodayRead />
          : page === "doctor" ? <DoctorPage />
          : page === "ask" ? <AskPage key={arg ?? ""} first={arg ? decodeURIComponent(arg) : null} />
          : page === "memories" ? <MemoriesPage />
          : page === "partner" ? (pregnant ? <PartnerToday /> : <PartnerCycleToday />)
          : partner ? (pregnant ? <PartnerToday /> : <PartnerCycleToday />)
          : <TodayPage />}
        </Suspense>
      </main>
    </div>
  );
}
