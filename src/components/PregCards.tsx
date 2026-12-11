import { useState } from "react";
import { dayItems, nourish } from "../../shared/food";
import type { Gestation } from "../../shared/pregnancy";
import type { Pregnancy } from "../../shared/types";
import type { WeekContent } from "../content/pregnancy";
import { recentSymptoms } from "../lib/pregnancy";
import { useStore } from "../lib/store";
import { useDeepDive } from "./DeepDive";

/**
 * The pregnancy Today cards that follow the mocks: one line each, a fold for more, and an
 * "Ask about…" chip instead of a paragraph.
 */

/** A small pill that opens Ask with the question already written. */
export function AskChip({ q, label }: { q: string; label?: string }) {
  return (
    <a className="ask-chip" href={`#/ask/${encodeURIComponent(q)}`}>
      {label ?? q}<span aria-hidden> ↗</span>
    </a>
  );
}

// Five clearly different hues (folate, choline, iron, DHA, protein): rose, amber, cyan, blue, green.
const RING_COLORS = ["#f08db4", "#f2c063", "#4fc8d6", "#7f95f5", "#9fd46e"];

/**
 * Nourish: the pregnancy nutrients as concentric rings, filled by what's logged today (the prenatal
 * counts once it's set up as a food). No calories here, and nothing is ever "over".
 */
export function NourishCard({ today }: { today: string }) {
  const { meals } = useStore();
  const n = nourish(dayItems(meals, today));
  const size = 112, c = size / 2;
  const line = !n.any ? "Fills in as you log food and your prenatal."
    : n.watch ? `${n.watch.label} is the one to watch today.`
    : "All five covered today.";
  return (
    <section className="card nourish" aria-label="Nourish">
      <div className="row between" style={{ alignItems: "baseline" }}>
        <h3 className="card-h">Nourish</h3>
        <a className="cap-link" href="#/food">Today ›</a>
      </div>
      <div className="nourish-body">
        <a href="#/food" className="nourish-rings" aria-label={n.rows.map((r) => `${r.label} ${Math.round(r.pct * 100)}%`).join(", ")}>
          <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} aria-hidden>
            {n.rows.map((row, i) => {
              const r = c - 6 - i * 9;
              const len = 2 * Math.PI * r;
              return (
                <g key={row.key} transform={`rotate(-90 ${c} ${c})`}>
                  <circle cx={c} cy={c} r={r} fill="none" stroke={RING_COLORS[i]} strokeOpacity={0.16} strokeWidth={5} />
                  {row.pct > 0 && <circle cx={c} cy={c} r={r} fill="none" stroke={RING_COLORS[i]} strokeWidth={5} strokeLinecap="round" strokeDasharray={`${len * row.pct} ${len}`} />}
                </g>
              );
            })}
          </svg>
        </a>
        <div className="stack" style={{ gap: 10, minWidth: 0 }}>
          <p className="nourish-line">{line}</p>
          <div className="nourish-key">
            {n.rows.map((r, i) => <span key={r.key}><i style={{ background: RING_COLORS[i] }} />{r.short}</span>)}
          </div>
          <AskChip q={n.watch && n.any ? `What could I eat today for more ${n.watch.label.toLowerCase()}?` : "Which nutrients matter most in pregnancy, and where do I get them?"}
            label={n.watch && n.any ? `What should I eat for ${n.watch.short.toLowerCase()}?` : "Which nutrients matter?"} />
        </div>
      </div>
    </section>
  );
}

/**
 * This week: the week's headline, then a fold with the baby and you lines. Today's read sits at the
 * bottom, and the chips take questions to Ask.
 */
export function ThisWeek({ g, preg, week, today }: { g: Gestation; preg: Pregnancy; week: WeekContent; today: string }) {
  const { aiEnabled, dayLogs } = useStore();
  const [open, setOpen] = useState(false);
  const symptom = recentSymptoms(dayLogs, today, 2)[0];
  const baby = week.baby[0]?.t;
  const you = week.body[0]?.t;
  return (
    <section className="card stack this-week" aria-label="This week">
      <div className="row between" style={{ alignItems: "baseline" }}>
        <h3 className="card-h">This week</h3>
        <a className="cap-link" href={`#/week/${g.weeks}`}>Week {g.weeks} ›</a>
      </div>
      <button className="tw-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>{week.headline}</span>
        <span className="tw-chev" aria-hidden>›</span>
      </button>
      {open && (
        <dl className="tw-lines">
          {baby && <><dt>Baby</dt><dd>{baby}</dd></>}
          {you && <><dt>You</dt><dd>{you}</dd></>}
        </dl>
      )}
      {aiEnabled && <ReadRow g={g} preg={preg} week={week} />}
      <div className="chip-row">
        <AskChip q={`What's typical in week ${g.weeks}?`} label={`Typical in week ${g.weeks}?`} />
        <AskChip q={symptom ? `Is ${symptom.toLowerCase()} normal at ${g.weeks} weeks?` : `What should I watch for in week ${g.weeks}?`}
          label={symptom ? `Is ${symptom.toLowerCase()} normal?` : "What to watch for?"} />
      </div>
    </section>
  );
}

/** Today's read as one row: its title and length, one tap to open. */
function ReadRow({ g, preg, week }: { g: Gestation; preg: Pregnancy; week: WeekContent }) {
  const { dive, err } = useDeepDive(g, preg, week);
  if (err) return null;
  return (
    <a className="read-row" href={`#/read/${g.weeks}`}>
      <span className="read-title">{dive ? dive.title : <span className="row muted"><span className="spin" /> Writing today's read…</span>}</span>
      <span className="cap">Read{dive ? ` · ${dive.minutes || 4} min` : ""} ›</span>
    </a>
  );
}
