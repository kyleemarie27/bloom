import { describe, expect, it } from "vitest";
import { NOT_IN_PREGNANCY, PREGNANCY_PINS, cleanTag, normTag, ouraTagName, sameSession, tagAmount, tagChoices, topTags } from "../shared/tags";
import { cleanDayEntry, entryEmpty, mergeDay, atOn } from "../shared/dayEntry";
import { fromMindful, readHealthImport } from "../shared/appleHealth";

describe("tags", () => {
  it("maps other words onto one tag and keeps her own", () => {
    expect(normTag("wine")).toBe("Alcohol");
    expect(normTag("  mag ")).toBe("Magnesium");
    expect(normTag("Beam Dream")).toBe("Beam");
    expect(normTag("breathwork")).toBe("Meditation");
    expect(normTag("cold plunge")).toBe("Cold plunge");
  });
  it("cleans amounts and rejects tags with no name or date", () => {
    expect(cleanTag({ date: "2026-12-05", name: "wine", amount: "2" })).toMatchObject({ name: "Alcohol", amount: 2 });
    expect(cleanTag({ date: "2026-12-05", name: "Stress", amount: 0 })?.amount).toBeNull();
    expect(cleanTag({ date: "2026-12-05", name: " " })).toBeNull();
    expect(cleanTag({ date: "12/05", name: "Stress" })).toBeNull();
  });
  it("words amounts by unit", () => {
    expect(tagAmount({ name: "Alcohol", amount: 1 })).toBe("1 drink");
    expect(tagAmount({ name: "Meditation", amount: 12 })).toBe("12 min");
    expect(tagAmount({ name: "Stress", amount: null })).toBe("");
  });
  it("keeps her order, then her own labels by use", () => {
    const tags = [1, 2, 3].map((i) => ({ date: `2026-12-0${i}`, name: "Magnesium" }))
      .concat([{ date: "2026-12-01", name: "Cold plunge" }, { date: "2026-12-02", name: "Red light" }, { date: "2026-12-03", name: "Red light" }]);
    const names = tagChoices(tags, "2026-12-05").map((c) => c.name);
    expect(names.slice(0, 8)).toEqual(["Alcohol", "Meditation", "Stress", "Travel", "Sick", "Time in nature", "Sunrise/sunset", "Presentation"]);
    expect(names.slice(-2)).toEqual(["Red light", "Cold plunge"]);
  });
  it("lands her words on the right label", () => {
    expect(normTag("airplane")).toBe("Travel");
    expect(normTag("stressful event")).toBe("Stress");
    expect(normTag("interview")).toBe("Presentation");
    expect(normTag("sunset")).toBe("Sunrise/sunset");
    expect(normTag("hike")).toBe("Time in nature");
  });
  it("treats the same meditation from Oura and Apple Health as one", () => {
    const a = { date: "2026-12-05", name: "Meditation", at: "2026-12-05T15:00:00Z" };
    expect(sameSession(a, { ...a, at: "2026-12-05T15:06:00Z" })).toBe(true);
    expect(sameSession(a, { ...a, at: "2026-12-05T18:00:00Z" })).toBe(false);
  });
});

describe("Apple Health mindful minutes", () => {
  it("become Meditation tags, alongside workouts", () => {
    const r = readHealthImport({ workouts: [
      { type: "Yoga", start: "2026-12-05T07:00:00-08:00", end: "2026-12-05T07:45:00-08:00" },
      { type: "Mindful Session", start: "2026-12-05T21:00:00-08:00", end: "2026-12-05T21:12:00-08:00" },
    ] });
    expect(r.workouts).toHaveLength(1);
    expect(r.tags).toEqual([expect.objectContaining({ name: "Meditation", amount: 12, date: "2026-12-05", source: "health" })]);
  });
  it("reads a mindful list on its own", () => {
    const r = readHealthImport({ mindful: [{ start: "2026-12-04 06:30:00 -0800", minutes: 10 }] });
    expect(r.workouts).toHaveLength(0);
    expect(r.skipped).toHaveLength(0);
    expect(r.tags[0]).toMatchObject({ date: "2026-12-04", amount: 10 });
    expect(typeof fromMindful({})).toBe("string");
  });
});

describe("day story", () => {
  const read = {
    date: "2026-12-05",
    meals: [{ slot: "dinner", items: [{ name: "Salmon", amount: "5 oz", kcal: 290, proteinG: 31, carbsG: 0, fatG: 18 }] }, { slot: "lunch", items: [] }],
    tags: [{ name: "wine", amount: 2, time: "19:30" }, { name: "Alcohol", amount: 1, time: "" }, { name: "Stress", amount: 0, time: "" }],
    workouts: [{ type: "yoga", minutes: 45, label: "Morning yoga", time: "7:00" }, { type: "dancing", minutes: 30 }],
    day: { flow: "", intercourse: false, cervical_mucus: "egg_white", mood: ["tired"], symptoms: [], notes: "", pregnancy_test: "positive" },
    warnings: [],
  };
  it("keeps only valid rows, one of each tag, and never a pregnancy test", () => {
    const e = cleanDayEntry(read, -480);
    expect(e.meals).toHaveLength(1);
    expect(e.meals[0].source).toBe("voice");
    expect(e.tags.map((t) => t.name)).toEqual(["Alcohol", "Stress"]);
    expect(e.tags[0].at).toBe("2026-12-06T03:30:00.000Z"); // 7:30 pm in California
    expect(e.workouts).toEqual([{ type: "yoga", minutes: 45, label: "Morning yoga", time: "07:00" }]);
    expect(e.day).toEqual({ cervical_mucus: "egg_white", mood: ["Tired"] });
    expect("pregnancy_test" in e.day).toBe(false);
    expect(entryEmpty(e)).toBe(false);
    expect(entryEmpty(cleanDayEntry({ date: "2026-12-05" }))).toBe(true);
  });
  it("places a said time in her time zone", () => {
    expect(atOn("2026-12-05", "07:00", -480)).toBe("2026-12-05T15:00:00.000Z");
    expect(atOn("2026-12-05", null, -480)).toBeNull();
  });
  it("adds to the day and never erases what's there", () => {
    const d = mergeDay({ date: "2026-12-05", flow: "light", mood: "Calm", symptoms: ["Cramps"], notes: "Slept badly", intercourse: true },
      { mood: ["Tired", "calm"], symptoms: ["Bloating"], notes: "Long day" }, "2026-12-05");
    expect(d).toMatchObject({ flow: "light", mood: "Calm, Tired", symptoms: ["Cramps", "Bloating"], notes: "Slept badly\nLong day", intercourse: true });
    expect(mergeDay(null, { flow: "spotting" }, "2026-12-06")).toMatchObject({ date: "2026-12-06", flow: "spotting", symptoms: [] });
  });
});

describe("Run-together Oura codes", () => {
  it("reads squashed codes as Bloom's own labels or as separate words", () => {
    expect(ouraTagName("tag_generic_socialgathering")).toBe("Social");
    expect(ouraTagName("tag_generic_latemeal")).toBe("Late meal");
    expect(ouraTagName("tag_generic_hotshower")).toBe("Hot shower");
    expect(ouraTagName("tag_generic_workout")).toBe("Workout");
  });
  it("puts right a name saved the old way, and leaves her own names alone", () => {
    expect(normTag("Socialgathering")).toBe("Social");
    expect(normTag("Coldplunge")).toBe("Cold plunge");
    expect(normTag("Book club")).toBe("Book club");
    expect(normTag("Zxqv")).toBe("Zxqv");
  });
});

describe("topTags", () => {
  it("puts the labels logged on the most days first, skips what doesn't fit, and fills from the catalog", () => {
    const t = (date: string, name: string) => ({ date, name, amount: null, at: null, source: "manual" }) as any;
    const tags = [t("2026-12-10", "Water"), t("2026-12-11", "Water"), t("2026-12-12", "Water"), t("2026-12-12", "Walk"), t("2026-12-11", "Walk"),
      t("2026-12-12", "Alcohol"), t("2026-12-12", "Alcohol"), t("2026-12-12", "Alcohol"), t("2026-10-01", "Sauna")];
    const top = topTags(tags, "2026-12-13", 4, new Set(["Alcohol"]));
    expect(top.slice(0, 2)).toEqual(["Water", "Walk"]);
    expect(top).toHaveLength(4);
    expect(top).not.toContain("Alcohol");
  });
});

describe("Oura tag categories and pregnancy habits", () => {
  it("drops Oura's category from a tag code and from names saved with it", () => {
    expect(ouraTagName("tag_sleep_alcohol")).toBe("Alcohol");
    expect(normTag("Sleep alcohol")).toBe("Alcohol");
    expect(normTag("Sleep debt")).toBe("Sleep debt");
  });

  it("keeps Alcohol and Beam off the pregnancy row, with stress, sex and journaling always offered", () => {
    const tags = [
      { date: "2026-12-10", name: "Sleep alcohol", amount: 1, at: null, source: "oura" },
      { date: "2026-12-11", name: "Beam", amount: null, at: null, source: "manual" },
      { date: "2026-12-11", name: "Tea", amount: null, at: null, source: "manual" },
    ];
    const row = topTags(tags, "2026-12-13", 6, NOT_IN_PREGNANCY, PREGNANCY_PINS);
    expect(row.slice(0, 4)).toEqual(["Stress", "Sex", "Journaling", "Tea"]);
    expect(row).not.toContain("Alcohol");
    expect(row).not.toContain("Beam");
  });
});

