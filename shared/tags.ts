/**
 * Tags: the little things in a day that might matter (a drink, a dinner out, a stressful call, magnesium,
 * ten minutes of meditation). Logged with a tap, from the day voice log, or brought in automatically
 * (meditation from Oura and Apple Health). Pure functions, shared by the app and the API.
 */

export interface Tag {
  id?: number;
  date: string;
  /** When it happened, if known (ISO). */
  at?: string | null;
  /** The tag's name as shown, e.g. "Alcohol". Custom tags keep her wording. */
  name: string;
  /** How much, in the tag's unit (drinks, minutes, mg); null for a plain yes. */
  amount?: number | null;
  /** "manual", "voice", "oura", "health". */
  source?: string;
  externalId?: string | null;
}

export interface TagDef {
  name: string;
  emoji: string;
  unit?: "drinks" | "min" | "mg" | "cups" | null;
  /** The amount a tap logs. */
  step?: number;
  group: "Body" | "Mind" | "Social" | "Supplements";
  /** Other words for it, so "wine" or "mag" land on the same tag. */
  also?: string[];
}

export const TAG_CATALOG: TagDef[] = [
  // Her order on the Log screen: the things she does most, first.
  { name: "Alcohol", emoji: "🍷", unit: "drinks", step: 1, group: "Body", also: ["wine", "beer", "cocktail", "drink", "drinks", "margarita", "champagne", "prosecco"] },
  { name: "Meditation", emoji: "🧘", unit: "min", step: 10, group: "Mind", also: ["meditated", "meditate", "breathwork", "breathing", "mindful", "mindfulness"] },
  { name: "Stress", emoji: "🌪️", group: "Mind", also: ["stressful event", "stressful", "stressed", "anxious day", "hard day", "deadline", "fight", "argument"] },
  { name: "Travel", emoji: "✈️", group: "Body", also: ["airplane", "plane", "flight", "flew", "travel day", "jet lag"] },
  { name: "Sick", emoji: "🤧", group: "Body", also: ["cold", "flu", "ill", "fever", "sickness", "illness", "sick day"] },
  { name: "Time in nature", emoji: "🌲", group: "Body", also: ["nature", "hike", "hiking", "park", "beach", "forest", "outside", "walk outside"] },
  { name: "Sunrise/sunset", emoji: "🌅", group: "Body", also: ["sunrise", "sunset", "morning light", "sunlight"] },
  { name: "Presentation", emoji: "🎤", group: "Mind", also: ["interview", "interview/presentation", "talk", "pitch", "keynote", "speaking", "public speaking"] },
  { name: "Caffeine late", emoji: "☕", group: "Body", also: ["afternoon coffee", "late coffee", "coffee after 2"] },
  { name: "Late meal", emoji: "🌙", group: "Body", also: ["ate late", "late dinner", "late snack"] },
  { name: "Sauna", emoji: "🔥", unit: "min", step: 15, group: "Body", also: ["hot tub", "steam room"] },
  { name: "Sun outside", emoji: "☀️", group: "Body", also: ["daylight"] },
  { name: "Screens late", emoji: "📱", group: "Body", also: ["phone in bed", "screens in bed", "tv late"] },
  { name: "Nap", emoji: "😴", unit: "min", step: 20, group: "Body", also: ["napped"] },
  { name: "Sex", emoji: "❤️", group: "Social", also: ["intercourse", "intimacy"] },
  { name: "Journaling", emoji: "📓", group: "Mind", also: ["journal", "journaled", "wrote"] },
  { name: "Therapy", emoji: "💬", group: "Mind", also: ["therapist", "counseling"] },
  { name: "Social", emoji: "🥂", group: "Social", also: ["dinner with friends", "party", "friends", "gathering", "social gathering", "date night", "event"] },
  { name: "Magnesium", emoji: "💊", unit: "mg", step: 200, group: "Supplements", also: ["mag", "magnesium glycinate"] },
  { name: "Beam", emoji: "🥛", group: "Supplements", also: ["beam dream", "beam"] },
  { name: "Hot shower", emoji: "🚿", group: "Body", also: ["hotshower", "shower", "bath", "warm bath"] },
  { name: "Tea", emoji: "🍵", group: "Body", also: ["herbal tea", "chamomile", "cup of tea"] },
  { name: "Melatonin", emoji: "💤", group: "Supplements" },
];

const FIND = new Map<string, TagDef>();
/** "Social gathering", "socialgathering" and "social_gathering" are one key. */
const squash = (w: string) => w.toLowerCase().replace(/[\s_\-/]+/g, "");
for (const d of TAG_CATALOG) for (const w of [d.name, ...(d.also ?? [])]) {
  FIND.set(w.toLowerCase(), d);
  if (!FIND.has(squash(w))) FIND.set(squash(w), d);
}

export const tagDef = (name: string): TagDef | undefined => FIND.get(name.trim().toLowerCase()) ?? FIND.get(squash(name));

/**
 * Words Oura's tag codes are built from. Some codes run words together ("socialgathering",
 * "hotshower"); these split them back into words when a code isn't one of Bloom's labels.
 */
const WORDS = new Set((
  "a after alcohol allergies anxiety away baby bath bed before blue breakfast breathwork caffeine cbd cold " +
  "concert cramps date day deadline dinner drink early ear evening event exercise family fan fasting food friends " +
  "gaming gathering glasses gratitude headache heavy home hot hotel ice illness in indoor injury interview " +
  "intermittent jet journaling kids lag late light lunch magnesium mask massage meal medication meditation " +
  "melatonin morning movie nap nature new night no noise out outdoor outside party period pet phone place plugs " +
  "plunge presentation reading recovery rest sauna screen screens sex shower sick sleep snack social spicy stress " +
  "sugar sun sunrise sunset supplement supplements therapy time travel tv vacation walk water white work workout yoga"
).split(" "));

/** "socialgathering" → "social gathering" when the whole code splits into known words; else as it was. */
export function splitWords(w: string): string {
  if (w.includes(" ") || w.length < 6) return w;
  // Fewest words wins, so "workout" stays one word rather than "work out".
  const best: (string[] | null)[] = [[]];
  for (let i = 1; i <= w.length; i++) {
    best[i] = null;
    for (let j = 0; j < i; j++) {
      const prev = best[j];
      if (prev && WORDS.has(w.slice(j, i)) && (!best[i] || prev.length + 1 < best[i]!.length)) best[i] = [...prev, w.slice(j, i)];
    }
  }
  return best[w.length]?.join(" ") ?? w;
}

/** One name for one thing: catalog words map to the catalog tag; anything else is tidied and kept. */
export function normTag(raw: string): string {
  let s = raw.replace(/[\s_]+/g, " ").trim().slice(0, 30);
  if (!s) return "";
  const d = tagDef(s);
  if (d) return d.name;
  // An Oura category left on the front ("Sleep alcohol", from before codes lost it): drop it if what's left is a label.
  const bare = s.replace(/^(generic|sleep|activity|readiness|lifestyle|health|body|mind)[\s_]+/i, "");
  if (bare !== s && tagDef(bare)) return tagDef(bare)!.name;
  // A run-together code from a sync ("hotshower"): split it, then try the catalog again.
  if (/^[a-z]+$/i.test(s)) {
    s = splitWords(s.toLowerCase());
    const d2 = tagDef(s);
    if (d2) return d2.name;
  }
  return s[0].toUpperCase() + s.slice(1);
}

/**
 * An Oura tag code as her label: "tag_generic_alcohol" → Alcohol, "tag_generic_late_meal" → Late meal,
 * "tag_generic_nocaffeine" → No caffeine; a custom tag keeps the name she gave it in Oura.
 */
export function ouraTagName(code: string | null | undefined, custom?: string | null): string {
  const c = (code ?? "").toLowerCase();
  if (!c || c === "custom" || c.startsWith("tag_custom")) return normTag(custom ?? "");
  let w = c.replace(/^tag_((generic|sleep|activity|readiness|lifestyle|health|body|mind)_)?/, "").replace(/_/g, " ").trim();
  if (/^no[a-z]/.test(w) && !tagDef(w)) w = "no " + w.slice(2);
  return normTag(w);
}

/** A tag from anything (the app, the voice log, a sync), held to sane values. Null when there's no name or date. */
export function cleanTag(x: any): Tag | null {
  if (!x || typeof x !== "object") return null;
  const date = typeof x.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x.date) ? x.date : null;
  const name = typeof x.name === "string" ? normTag(x.name) : "";
  if (!date || !name) return null;
  const n = x.amount === null || x.amount === undefined || x.amount === "" ? null : Number(x.amount);
  const amount = n !== null && Number.isFinite(n) && n > 0 ? Math.min(Math.round(n * 10) / 10, 10000) : null;
  const at = typeof x.at === "string" && !Number.isNaN(Date.parse(x.at)) ? new Date(x.at).toISOString() : null;
  return {
    date, name, amount, at,
    source: typeof x.source === "string" ? x.source.slice(0, 20) : "manual",
    externalId: typeof x.externalId === "string" ? x.externalId.slice(0, 80) : null,
  };
}

/** "2 drinks", "15 min", "400 mg", or "" for a plain tag. */
export function tagAmount(t: Pick<Tag, "name" | "amount">): string {
  if (t.amount == null) return "";
  const u = tagDef(t.name)?.unit;
  if (u === "drinks") return `${t.amount} ${t.amount === 1 ? "drink" : "drinks"}`;
  return u ? `${t.amount} ${u}` : String(t.amount);
}

/**
 * The chips to show, most used first: her recent tags (last 60 days), then the rest of the catalog.
 * Custom tags she's used show too.
 */
export function tagChoices(tags: Tag[], today: string): { name: string; emoji: string; def?: TagDef }[] {
  // The catalog keeps her order. Her own labels follow, most-used in the last 60 days first.
  const from = new Date(Date.parse(today) - 60 * 86_400_000).toISOString().slice(0, 10);
  const counts = new Map<string, number>();
  for (const t of tags) if (t.date >= from) counts.set(t.name, (counts.get(t.name) ?? 0) + 1);
  const catalog = TAG_CATALOG.map((d) => d.name);
  const own = [...counts.keys()].filter((n) => !catalog.includes(n))
    .sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0) || a.localeCompare(b));
  return [...catalog, ...own].map((name) => ({ name, emoji: tagDef(name)?.emoji ?? "🏷️", def: tagDef(name) }));
}

/**
 * Her habits, most-used first: labels logged on the most days in the last 30, then (to fill a row
 * on a new account) the catalog in its order. `skip` drops labels that don't fit right now (e.g.
 * Alcohol in pregnancy).
 */
export function topTags(tags: Tag[], today: string, n: number, skip: Set<string> = new Set(), pin: string[] = []): string[] {
  const from = new Date(Date.parse(today) - 30 * 86_400_000).toISOString().slice(0, 10);
  const days = new Map<string, Set<string>>();
  for (const t of tags) {
    const name = normTag(t.name);
    if (t.date < from || t.date > today || skip.has(name)) continue;
    if (!days.has(name)) days.set(name, new Set());
    days.get(name)!.add(t.date);
  }
  const used = [...days.keys()].sort((a, b) => days.get(b)!.size - days.get(a)!.size || a.localeCompare(b));
  const fill = TAG_CATALOG.map((d) => d.name).filter((x) => !skip.has(x));
  return [...new Set([...pin.filter((x) => !skip.has(x)), ...used, ...fill])].slice(0, n);
}

/** Labels that don't fit a pregnancy, kept off its habit row and label list. */
export const NOT_IN_PREGNANCY = new Set(["Alcohol", "Beam", "Sauna", "Melatonin"]);
/** Labels the pregnancy habit row always offers, ahead of her most-used. */
export const PREGNANCY_PINS = ["Stress", "Sex", "Journaling"];

/**
 * Meditation from two places (Oura and Apple Health, and the Oura app writes to Apple Health too):
 * the same session seen twice is one session. Two are the same when they're on the same day and start
 * within 10 minutes of each other.
 */
export function sameSession(a: Pick<Tag, "date" | "at" | "name">, b: Pick<Tag, "date" | "at" | "name">): boolean {
  if (a.name !== b.name || a.date !== b.date || !a.at || !b.at) return false;
  return Math.abs(Date.parse(a.at) - Date.parse(b.at)) <= 10 * 60_000;
}

/** Day → tag names that day (a tag logged twice counts once), for insights. */
export function tagsByDay(tags: Tag[]): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const t of tags) {
    if (!out.has(t.date)) out.set(t.date, new Set());
    out.get(t.date)!.add(t.name);
  }
  return out;
}
