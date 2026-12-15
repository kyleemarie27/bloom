import { describe, expect, it } from "vitest";
import { dayPoints, fallbackQuiz, FALLBACK_QUIZ, guessAbout, needsRewrite, norm, scores, themeFor, weekStart, type DuelRecord } from "../shared/duel";
import { addDays } from "../shared/dates";

const day = (date: string, about: "me" | "partner" = "me"): DuelRecord["day"] => ({
  date, level: "Window week", theme: "Sperm health",
  quiz: [FALLBACK_QUIZ[0], FALLBACK_QUIZ[1]],
  guess: { about, self: "Pick tonight:", guess: "What would Kylee pick?", options: ["a", "b", "c"] },
});

describe("Daily Duel scoring", () => {
  it("gives a point per right answer, and both of you a point when the guess matches", () => {
    const r: DuelRecord = { date: "2026-11-13", day: day("2026-11-13", "me"), picks: {
      me: { quiz: [1, 0], guess: 2 },        // both right, and the guess matched
      partner: { quiz: [0, 0], guess: 2 },   // one right, guessed right
    } };
    expect(dayPoints(r, "me")).toBe(3);
    expect(dayPoints(r, "partner")).toBe(2);
    // No match point until both have played.
    expect(dayPoints({ ...r, picks: { partner: r.picks.partner } }, "partner")).toBe(1);
    expect(dayPoints({ ...r, picks: { me: r.picks.me } }, "me")).toBe(2);
    // A wrong guess scores no one.
    expect(dayPoints({ ...r, picks: { ...r.picks, partner: { quiz: [0, 0], guess: 1 } } }, "me")).toBe(2);
  });

  it("gives you both the same most possible points every day, whoever is guessed", () => {
    for (const about of ["me", "partner"] as const) {
      const perfect: DuelRecord = { date: "2026-11-13", day: day("2026-11-13", about), picks: {
        me: { quiz: [1, 0], guess: 2 }, partner: { quiz: [1, 0], guess: 2 },
      } };
      expect(dayPoints(perfect, "me")).toBe(dayPoints(perfect, "partner"));
    }
  });

  it("counts this week, last week and a streak of days you both played", () => {
    const both = (d: string): DuelRecord => ({ date: d, day: day(d), picks: { me: { quiz: [1, 0], guess: 0 }, partner: { quiz: [1, 1], guess: 0 } } });
    const today = "2026-11-13"; // a Friday
    const recs = [both("2026-11-05"), both("2026-11-11"), both("2026-11-12"), { date: today, day: day(today), picks: { me: { quiz: [1, 0], guess: 0 } } }];
    const s = scores(recs, today);
    expect(weekStart(today)).toBe("2026-11-09");
    expect(s.week.me).toBe(8); // 3 + 3 (two right, a match) + 2 today (no match until both play)
    expect(s.lastWeek.me).toBe(3);
    expect(s.streak).toBe(2); // today isn't done by both yet, so it counts from yesterday
  });
});

describe("no repeats", () => {
  it("treats rewordings that only differ in names, case or punctuation as the same question", () => {
    expect(norm("What would Kylee pick tonight?", ["Kylee"])).toBe(norm("what would  pick TONIGHT", []));
  });
  it("alternates who's guessed and moves the theme every week", () => {
    expect(guessAbout("2026-11-13")).not.toBe(guessAbout("2026-11-14"));
    expect(themeFor("ttc", "2026-11-09")).toBe(themeFor("ttc", "2026-11-15"));
    expect(themeFor("ttc", "2026-11-09")).not.toBe(themeFor("ttc", addDays("2026-11-09", 7)));
  });
  it("has a fallback bank with no duplicates and valid answers", () => {
    const seen = new Set(FALLBACK_QUIZ.map((q) => norm(q.q)));
    expect(seen.size).toBe(FALLBACK_QUIZ.length);
    for (const q of FALLBACK_QUIZ) expect(q.answer).toBeLessThan(q.options.length);
  });
});

describe("Duel after the stage changes", () => {
  it("rewrites a duel written while trying once the test is positive, if nobody has played", () => {
    // Saved before the stage field existed: counts as written while trying.
    expect(needsRewrite({}, "pregnancy", 0)).toBe(true);
    expect(needsRewrite({ stage: "ttc" }, "pregnancy", 0)).toBe(true);
  });
  it("keeps the questions once either of you has played (answers are final)", () => {
    expect(needsRewrite({ stage: "ttc" }, "pregnancy", 1)).toBe(false);
  });
  it("leaves a duel alone when the stage is the same", () => {
    expect(needsRewrite({ stage: "pregnancy" }, "pregnancy", 0)).toBe(false);
    expect(needsRewrite({}, "ttc", 0)).toBe(false);
  });
});

describe("Hand-written duel questions by stage", () => {
  it("uses pregnancy questions in pregnancy, and every one is well formed", () => {
    const bank = fallbackQuiz("pregnancy");
    expect(bank).not.toBe(fallbackQuiz("ttc"));
    for (const x of bank) {
      expect(x.options.length).toBeGreaterThanOrEqual(3);
      expect(x.answer).toBeLessThan(x.options.length);
      expect(x.q).not.toMatch(/ovulat|sperm|conceiv|fertile|LH/i);
    }
  });
});
