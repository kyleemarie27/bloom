import { PHASE_NAME, phaseFor } from "../../shared/cycle";
import { addDays, isISODate, localToday, prettyDate } from "../../shared/dates";
import { LH_LABEL } from "../../shared/lh";
import { gaLabel, gestation } from "../../shared/pregnancy";
import { DayEditor } from "../components/DayEditor";
import { DayRecord, DayStory, TagsCard } from "../components/LogParts";
import { PregnancyEditor } from "../components/PregnancyEditor";
import { usePregnancy } from "../lib/pregnancy";
import { LhUploadButton } from "../components/LhUpload";
import { api } from "../lib/api";
import { useStore } from "../lib/store";
import type { DayLog, LhTest } from "../../shared/types";

export function DayPage({ date }: { date: string }) {
  const { model, lhTests, reload, role, byDate, tags } = useStore();
  const p = usePregnancy();
  if (!isISODate(date)) return <p>That date doesn't look right.</p>;
  const pregDay = p && date >= p.preg.lmp;
  const info = phaseFor(date, model);
  const tests = lhTests.filter((t) => t.date === date);
  const go = (d: string) => (window.location.hash = `#/day/${d}`);

  const isToday = date === localToday();
  return (
    <div className="stack log-page" style={{ gap: 26 }}>
      <header className="mast-page">
        <div className="row between">
          <button className="link-btn cap" onClick={() => go(addDays(date, -1))} aria-label="Previous day">‹ {prettyDate(addDays(date, -1))}</button>
          {!isToday && <button className="link-btn cap" onClick={() => go(addDays(date, 1))} aria-label="Next day">{prettyDate(addDays(date, 1))} ›</button>}
        </div>
        <h1 className="display">{isToday ? <>The day, <em>so far</em></> : <>{prettyDate(date, true).replace(/,.*/, "")}, <em>{prettyDate(date)}</em></>}</h1>
        <div className="cap" style={{ marginTop: 8 }}>
          {pregDay ? `${gaLabel(gestation(date, p.preg))} pregnant` : info.cycleDay ? `Cycle day ${info.cycleDay} · ${PHASE_NAME[info.phase]}` : ""}
        </div>
      </header>

      {role === "partner" && !pregDay ? <DaySummary log={byDate.get(date)} tests={tests} /> : <>
      {role !== "partner" && pregDay ? <>
        {/* Pregnancy: food first (logged all day), then the story and how you are; labels fold away. */}
        <DayRecord date={date} />
        <DayStory key={date} date={date} />
        <div className="card stack">
          <h2>How you are</h2>
          <PregnancyEditor date={date} preg={p.preg} />
        </div>
        <details className="log-more labels-more" open={tags.some((t) => t.date === date) || undefined}>
          <summary>Labels <em>&amp;</em> habits</summary>
          <TagsCard date={date} pregnant headless />
        </details>
      </> : <>
      {role !== "partner" && <>
        <DayStory key={date} date={date} />
        <TagsCard date={date} pregnant={!!pregDay} />
        <DayRecord date={date} />
      </>}
      <div className="card stack">
        {role !== "partner" && <h2>{pregDay ? "Pregnancy" : "Cycle"}</h2>}
        {pregDay ? <PregnancyEditor date={date} preg={p.preg} /> : <DayEditor date={date} />}
      </div>
      </>}

      {!pregDay && <div className="card stack">
        <h2>LH tests</h2>
        {tests.length === 0 && <p className="muted small">No LH tests logged for this day.</p>}
        {tests.map((t) => (
          <div key={t.id} className="row between">
            <div className="row">
              {t.has_photo && <img className="thumb" src={`/api/lh?id=${t.id}`} alt="LH strip" loading="lazy" />}
              <span className={`lh-badge lh-${t.level}`}>{LH_LABEL[t.level]}</span>
              {t.ratio !== null && <b>{Number(t.ratio).toFixed(2)}</b>}
              {t.source && t.source !== "manual" && <span className="tiny muted">from {t.source}</span>}
            </div>
            <button
              className="btn ghost danger small"
              onClick={async () => {
                if (!confirm("Delete this LH reading?")) return;
                await api.deleteLh(t.id!);
                await reload();
              }}
            >
              Delete
            </button>
          </div>
        ))}
        <div className="row wrap"><LhUploadButton date={date} /></div>
      </div>}
      </>}
    </div>
  );
}

/** What was logged that day, for the partner (who can read but not change logs). */
function DaySummary({ log, tests }: { log?: DayLog; tests: LhTest[] }) {
  const rows: [string, string][] = [];
  if (log?.flow && log.flow !== "none") rows.push(["Flow", log.flow[0].toUpperCase() + log.flow.slice(1)]);
  if (log?.intercourse) rows.push(["♥", "Yes"]);
  if (log?.cervical_mucus) rows.push(["Mucus", log.cervical_mucus === "egg_white" ? "Egg white" : log.cervical_mucus[0].toUpperCase() + log.cervical_mucus.slice(1)]);
  for (const t of tests) rows.push(["LH", `${t.ratio !== null ? Number(t.ratio).toFixed(2) + " " : ""}${LH_LABEL[t.level]}`]);
  if (log?.mood) rows.push(["Mood", log.mood]);
  if (log?.symptoms?.length) rows.push(["Symptoms", log.symptoms.join(", ")]);
  if (log?.pregnancy_test) rows.push(["Pregnancy test", log.pregnancy_test[0].toUpperCase() + log.pregnancy_test.slice(1)]);
  return (
    <div className="card stack">
      {rows.length ? rows.map(([k, v]) => (
        <div key={k + v} className="row between small"><span className="muted">{k}</span><b>{v}</b></div>
      )) : <p className="muted small">Nothing logged this day.</p>}
    </div>
  );
}
