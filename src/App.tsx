import { AskPage } from "./components/AskBloom";
import { localToday } from "../shared/dates";
import { activePregnancy } from "../shared/pregnancy";
import { useRoute, useStore } from "./lib/store";
import { CalendarPage } from "./pages/Calendar";
import { DayPage } from "./pages/DayPage";
import { DoctorPage } from "./pages/DoctorPage";
import { FoodPage } from "./pages/FoodPage";
import { ImportPage } from "./pages/Import";
import { InsightsPage } from "./pages/Insights";
import { LoginPage } from "./pages/Login";
import { MemoriesPage } from "./pages/MemoriesPage";
import { PartnerToday } from "./pages/PartnerToday";
import { PartnerCycleToday } from "./pages/PartnerCycleToday";
import { SettingsPage } from "./pages/Settings";
import { TodayPage } from "./pages/Today";
import { WeekPage, WeeksPage } from "./pages/WeeksPage";
import { WhoPage } from "./pages/WhoPage";
import { shouldAskViewer } from "./lib/viewer";

export function App() {
  const { loading, authed, settings, role, auth } = useStore();
  const [route] = useRoute();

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
  const OTHER = ["calendar", "day", "insights", "food", "settings", "import", "weeks", "week", "doctor", "ask", "memories"];
  const isToday = !pregnant && !OTHER.includes(page ?? "");

  return (
    <div className={`app${pregnant ? " pregnant" : ""}`}>
      <nav className="nav" aria-label="Main">
        <div className="brand">Bloom</div>
        {link("today", "Today", page === "today" || page === "settings" || page === "import")}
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
        {page === "calendar" ? <CalendarPage view={arg} />
          : page === "day" ? <DayPage date={arg ?? today} />
          : page === "insights" ? <InsightsPage />
          : page === "food" && !partner ? <FoodPage date={arg} />
          : page === "settings" ? <SettingsPage focus={arg} />
          : page === "import" ? <ImportPage />
          : page === "weeks" ? <WeeksPage />
          : page === "week" ? <WeekPage week={Number(arg)} tab={route[2]} />
          : page === "doctor" ? <DoctorPage />
          : page === "ask" ? <AskPage key={arg ?? ""} first={arg ? decodeURIComponent(arg) : null} />
          : page === "memories" ? <MemoriesPage />
          : page === "partner" ? (pregnant ? <PartnerToday /> : <PartnerCycleToday />)
          : partner ? (pregnant ? <PartnerToday /> : <PartnerCycleToday />)
          : <TodayPage />}
      </main>
    </div>
  );
}
