import { addDays, diffDays } from "./dates.js";

/**
 * The Daily Duel: both of you get the same three questions each day. Two quiz questions (one about
 * where you are right now, one from this week's theme) and one "guess me": one of you answers about
 * yourself and the other guesses. You see each other's picks only after you've both played.
 * Friendly scoring: 1 point per right quiz answer. A right guess is a match and scores 1 for both of
 * you, so the day's guessee is never a point behind. The streak counts days you both played.
 */
export type Author = "me" | "partner";

export interface DuelQuiz {
  q: string;
  options: string[];
  /** Index of the right option. Hidden from a player until they've answered. */
  answer: number;
  /** One short line on why, shown after answering. */
  explain: string;
  topic: string;
}

export interface DuelGuess {
  /** Whose answer it is: that person answers for real, the other guesses. */
  about: Author;
  /** Asked to the person it's about ("What sounds best tonight?"). */
  self: string;
  /** Asked to the guesser ("What would Kylee pick tonight?"). */
  guess: string;
  options: string[];
}

export interface DuelDay {
  date: string;
  /** The level badge: where you are ("Window week", "Week 12"). */
  level: string;
  /** This week's theme. */
  theme: string;
  quiz: DuelQuiz[];
  guess: DuelGuess;
  /** What it was written for. Days saved before this field existed were all written while trying. */
  stage?: Stage;
}

export interface DuelPicks {
  quiz: number[];
  guess: number;
}

export interface DuelRecord {
  date: string;
  day: DuelDay;
  picks: Partial<Record<Author, DuelPicks>>;
}

export const other = (a: Author): Author => (a === "me" ? "partner" : "me");

/**
 * Points one person scored on one day: a point per right quiz answer, and a point each when the guess
 * matches (only once both have played). Both of you can score 3 every day.
 */
export function dayPoints(r: DuelRecord, who: Author): number {
  const p = r.picks[who];
  if (!p) return 0;
  let n = r.day.quiz.reduce((s, q, i) => s + (p.quiz[i] === q.answer ? 1 : 0), 0);
  const subject = r.picks[r.day.guess.about];
  const guesser = r.picks[other(r.day.guess.about)];
  if (subject && guesser && subject.guess === guesser.guess) n++;
  return n;
}

/** Monday of the week a date falls in. */
export function weekStart(date: string): string {
  const dow = (new Date(date + "T00:00:00Z").getUTCDay() + 6) % 7;
  return addDays(date, -dow);
}

export interface DuelScores {
  week: Record<Author, number>;
  lastWeek: Record<Author, number>;
  all: Record<Author, number>;
  /** Days in a row you both played, ending today (or yesterday, if today isn't done yet). */
  streak: number;
}

export function scores(records: DuelRecord[], today: string): DuelScores {
  const zero = () => ({ me: 0, partner: 0 });
  const out: DuelScores = { week: zero(), lastWeek: zero(), all: zero(), streak: 0 };
  const ws = weekStart(today);
  const lastWs = addDays(ws, -7);
  for (const r of records) {
    for (const who of ["me", "partner"] as Author[]) {
      const pts = dayPoints(r, who);
      out.all[who] += pts;
      if (r.date >= ws && r.date <= today) out.week[who] += pts;
      else if (r.date >= lastWs && r.date < ws) out.lastWeek[who] += pts;
    }
  }
  const both = new Set(records.filter((r) => r.picks.me && r.picks.partner).map((r) => r.date));
  let d = both.has(today) ? today : addDays(today, -1);
  while (both.has(d)) {
    out.streak++;
    d = addDays(d, -1);
  }
  return out;
}

/** Text normalized for duplicate checks: lowercase letters and digits only, names removed. */
export function norm(s: string, names: string[] = []): string {
  let t = s.toLowerCase();
  for (const n of names.filter(Boolean)) t = t.split(n.toLowerCase()).join("");
  return t.replace(/[^a-z0-9]+/g, "");
}

/** Whose turn it is to be guessed: alternates by day. */
export function guessAbout(date: string): Author {
  return Math.abs(diffDays(date, "2026-01-05")) % 2 === 0 ? "me" : "partner";
}

export type Stage = "ttc" | "pregnancy" | "baby";

/**
 * A day's duel is written once, on the first open. If the stage has moved since (a positive test
 * that morning) and neither of you has played yet, it's written again for where you are now.
 * Answers are final, so a day someone has already played keeps its questions.
 */
export function needsRewrite(day: Pick<DuelDay, "stage">, now: Stage, played: number): boolean {
  return played === 0 && (day.stage ?? "ttc") !== now;
}

/** Weekly themes for the second quiz question, per stage. Each week moves to the next. */
export const THEMES: Record<Stage, string[]> = {
  ttc: [
    "How the fertile window works",
    "LH, mucus and temperature",
    "Sperm health",
    "Hormones through the cycle",
    "Food, sleep and stress",
    "What happens at conception",
    "The two-week wait",
    "Early pregnancy basics",
    "Fertility myths",
    "When to see a fertility doctor",
  ],
  pregnancy: [
    "Prenatal tests and scans",
    "Food and medicine safety",
    "How the baby grows",
    "Signs of labor",
    "Stages of labor",
    "Pain relief options",
    "The partner's role at the birth",
    "The first hours after birth",
    "Feeding a newborn",
    "Safe sleep",
    "Postpartum recovery",
    "Baby care basics",
  ],
  baby: [
    "Newborn sleep",
    "Feeding and growth",
    "Milestones",
    "Postpartum recovery",
    "Soothing and crying",
    "Baby health and checkups",
    "Play and development",
    "Teamwork as new parents",
  ],
};

export function themeFor(stage: Stage, date: string): string {
  const list = THEMES[stage];
  const wk = Math.floor(diffDays(weekStart(date), "2026-01-05") / 7);
  return list[((wk % list.length) + list.length) % list.length];
}

/** Hand-written questions used only when AI is off. Picked so none repeat until they run out. */
export const FALLBACK_QUIZ: DuelQuiz[] = [
  { q: "How long can sperm survive in fertile cervical mucus?", options: ["About 12 hours", "Up to 5 days", "About 2 weeks"], answer: 1, explain: "That's why the days before ovulation count most.", topic: "fertile window" },
  { q: "How long does an egg live after ovulation?", options: ["12–24 hours", "3 days", "A week"], answer: 0, explain: "Short, so sperm waiting ahead of time gives the best odds.", topic: "fertile window" },
  { q: "Which days give the best odds of conceiving?", options: ["The week after the period", "The 2 days before ovulation and ovulation day", "The day the period is due"], answer: 1, explain: "The three days ending on ovulation.", topic: "fertile window" },
  { q: "After an LH Peak, ovulation usually follows within…", options: ["12–36 hours", "3–4 days", "A week"], answer: 0, explain: "The surge triggers the egg's release.", topic: "LH" },
  { q: "What does a temperature rise that holds for 3 nights tell you?", options: ["Ovulation is tomorrow", "Ovulation already happened", "A period is coming"], answer: 1, explain: "Progesterone after ovulation lifts temperature.", topic: "temperature" },
  { q: "What does egg-white cervical mucus mean?", options: ["Infection", "Peak fertility", "Period starting"], answer: 1, explain: "Stretchy, clear mucus helps sperm swim.", topic: "mucus" },
  { q: "How long does it take the body to make new sperm?", options: ["About 3 days", "About 3 weeks", "About 3 months"], answer: 2, explain: "Habits now pay off a few cycles from now.", topic: "sperm health" },
  { q: "Which lowers sperm quality?", options: ["Hot tubs and saunas", "Drinking water", "Daily walks"], answer: 0, explain: "Sperm like it a few degrees cooler than the body.", topic: "sperm health" },
  { q: "How often should you have sex in the fertile window?", options: ["Only on ovulation day", "Every 1–2 days", "Three times a day"], answer: 1, explain: "Every other day works about as well as daily.", topic: "timing" },
  { q: "When does implantation usually happen?", options: ["1–2 days after ovulation", "6–10 days after ovulation", "On the day the period is due"], answer: 1, explain: "Most often around 8–9 days past ovulation.", topic: "two-week wait" },
  { q: "When is a home pregnancy test reasonably reliable?", options: ["5 days after ovulation", "About 12–14 days after ovulation", "Only after a missed period by 2 weeks"], answer: 1, explain: "hCG needs time to build up.", topic: "testing" },
  { q: "Which vitamin matters most before and in early pregnancy?", options: ["Folic acid", "Vitamin K", "Vitamin E"], answer: 0, explain: "It protects early neural tube development.", topic: "nutrition" },
  { q: "What share of healthy couples conceive in any one cycle?", options: ["About 1 in 5", "About 1 in 2", "About 9 in 10"], answer: 0, explain: "Most take a few cycles, even with perfect timing.", topic: "odds" },
  { q: "Which hormone rises after ovulation and keeps the uterine lining?", options: ["Estrogen", "Progesterone", "Testosterone"], answer: 1, explain: "It's also why temperature goes up.", topic: "hormones" },
  { q: "What causes period cramps?", options: ["Prostaglandins", "Low iron", "Progesterone"], answer: 0, explain: "They make the uterus contract.", topic: "period" },
];

/** The same, for pregnancy: what's typical and what's coming. Wording follows CLAUDE.md (no diagnosis). */
export const FALLBACK_QUIZ_PREGNANCY: DuelQuiz[] = [
  { q: "Which hormone does a home pregnancy test pick up?", options: ["hCG", "Progesterone", "Estrogen"], answer: 0, explain: "Early on it roughly doubles every 2 to 3 days.", topic: "early weeks" },
  { q: "Around when can an ultrasound often first show a heartbeat flicker?", options: ["Week 3", "About week 6", "Week 12"], answer: 1, explain: "Often from about 6 weeks. Timing varies, so an early scan sometimes needs a repeat.", topic: "scans" },
  { q: "When does the first trimester end?", options: ["Week 10", "End of week 13", "Week 20"], answer: 1, explain: "Week 14 starts the second trimester.", topic: "milestones" },
  { q: "By late pregnancy, blood volume has gone up by about…", options: ["10%", "45%", "100%"], answer: 1, explain: "Roughly 40 to 50%, one reason tiredness and a faster heart rate are typical.", topic: "your body" },
  { q: "How much caffeine a day do most guidelines allow in pregnancy?", options: ["None at all", "Up to 200 mg", "Up to 600 mg"], answer: 1, explain: "About one 12 oz drip coffee.", topic: "food" },
  { q: "Which nutrient do most prenatal vitamins have little of?", options: ["Folate", "Choline", "Iron"], answer: 1, explain: "Eggs are the easy source, about 150 mg each.", topic: "food" },
  { q: "What usually helps morning sickness most?", options: ["Small, frequent snacks", "Skipping breakfast", "Bigger meals"], answer: 0, explain: "An empty stomach tends to make nausea worse.", topic: "symptoms" },
  { q: "When is the anatomy scan usually done?", options: ["Weeks 8–10", "Weeks 18–22", "Week 36"], answer: 1, explain: "The detailed look at baby's organs, growth and the placenta.", topic: "scans" },
  { q: "When do most people first feel the baby move?", options: ["Weeks 8–10", "Weeks 16–22", "Week 30"], answer: 1, explain: "Often toward the later end in a first pregnancy.", topic: "milestones" },
  { q: "Which cheese is worth skipping in pregnancy?", options: ["Unpasteurized soft cheese", "Aged cheddar", "Pasteurized mozzarella"], answer: 0, explain: "Listeria is the worry; the label says whether it's pasteurized.", topic: "food" },
  { q: "At 12 weeks, the baby is about the size of…", options: ["A blueberry", "A lime", "A melon"], answer: 1, explain: "Around 5 to 6 cm long.", topic: "baby" },
  { q: "When is the glucose screening test usually done?", options: ["Week 12", "Weeks 24–28", "Week 38"], answer: 1, explain: "A sweet drink, then a blood test an hour later.", topic: "checkups" },
];

/** The hand-written bank for a stage (used only when AI is off or fails). */
export const fallbackQuiz = (stage: Stage): DuelQuiz[] => (stage === "pregnancy" ? FALLBACK_QUIZ_PREGNANCY : FALLBACK_QUIZ);

export const FALLBACK_GUESS: Omit<DuelGuess, "about">[] = [
  { self: "Pick tonight:", guess: "What would {name} pick tonight?", options: ["Couch and a movie", "A walk", "Dinner out"] },
  { self: "Your perfect Saturday morning:", guess: "{name}'s perfect Saturday morning?", options: ["Sleep in", "Coffee out", "A workout", "Breakfast in bed"] },
  { self: "Comfort food right now:", guess: "{name}'s comfort food right now?", options: ["Pizza", "Pasta", "Soup", "Something sweet"] },
  { self: "Dream trip this year:", guess: "{name}'s dream trip this year?", options: ["Beach", "Mountains", "A city", "Staycation"] },
  { self: "Best way to end a hard day:", guess: "How would {name} end a hard day?", options: ["Talk it out", "Alone time", "A hug", "A show"] },
  { self: "First thing you'd teach our kid:", guess: "First thing {name} would teach your kid?", options: ["Kindness", "A sport", "Cooking", "Music"] },
  { self: "Your love language this week:", guess: "{name}'s love language this week?", options: ["Words", "Touch", "Help with things", "Time together", "A small gift"] },
  { self: "Most excited about as a parent:", guess: "What is {name} most excited about as a parent?", options: ["First smile", "First words", "Family trips", "Bedtime stories"] },
];
