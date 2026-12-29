import type { VercelRequest } from "@vercel/node";
import { diffDays, isISODate } from "../shared/dates.js";
import { draftProblems, experimentToCheck, formatsFor, isComplete, READ_FORMATS, type DailyRead, type PastRead, type ReadFormat } from "../shared/dailyRead.js";
import { method, requireRole, route, type Role } from "./_lib/auth.js";
import { askJson, fakeAi } from "./_lib/claude.js";
import { HttpError, q } from "./_lib/db.js";
import { factsPrompt, loadFacts } from "./_lib/memory.js";

const SYSTEM = `You write the one short daily read in a private pregnancy app, for one reader who has opened it every day and is bored of being told the same things. She is smart, reads widely and already knows the basics. Your only job is to tell her something she didn't know, that fits her, in very few words.

First, in "candidates", sketch 4 to 6 different ideas across the formats on offer. For each, say honestly whether it's familiar: anything a typical pregnancy app, book or article would say this week is familiar (hormones make you tired, the placenta is taking over, baby is the size of a fruit, eat small meals for nausea, drink water, rest). Then write up the most surprising, specific, useful one that isn't familiar.

Hard rules:
- "alreadyCovered" is everything earlier reads have said. Never repeat, reword or build a read around any of it, unless something in her context has changed, and then lead with what changed.
- One idea only. "body" is 80 to 120 words, plain text, at most 2 short paragraphs. Start with the interesting part itself.
- No recap of how far along she is, no symptoms list, no pep talk, no "your body is doing amazing work", no summary, no sign-off, no teaser, no rhetorical question to open.
- Be concrete: names, amounts, times, places. Fit it to her when the context really changes the advice; don't mention her data just to show you saw it.
- Don't make symptoms the default topic. Use one only if there's something new to say about it.
- "title" is under 9 words and says the actual point, not a tease.
- "deeper" is 120 to 200 more words for when she taps Go deeper: the how or the evidence, all new, never restating the body.
- "covered" lists the 2 to 5 separate facts you used (body and deeper), each a short plain sentence, for the memory.
- "experiment" is one line for the experiment format, otherwise "".

Accuracy and care:
- Evidence-based (ACOG, CDC, SMFM). Never invent a study, a number or a custom. Say plainly when evidence is thin. If unsure of an idea, pick another.
- Never diagnose, promise an outcome, or bring up miscarriage or loss statistics. Don't read anything into sleep, temperature or heart data.
- If the last 2 days of logs include bleeding, strong or one-sided pain, fever or severe vomiting, start the body with one calm sentence to call her doctor today. Skip that for anything in "doctorAlreadyKnows": her doctor has it in hand, so don't bring it up at all unless it has got worse since.
- Scans and labs, if you use them, are "typical" or "worth asking about", never interpreted further.`;

const PARTNER = `

Today's reader is her partner, not her. Write to the partner, about supporting her or understanding this stage. Everything above still applies; refer to her by first name if given, and use no pronouns for her.`;

export const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["candidates", "format", "title", "body", "deeper", "covered", "experiment"],
  properties: {
    candidates: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["format", "idea", "familiar"],
        properties: { format: { type: "string", enum: Object.keys(READ_FORMATS) }, idea: { type: "string" }, familiar: { type: "boolean" } },
      },
    },
    format: { type: "string", enum: Object.keys(READ_FORMATS) },
    title: { type: "string" },
    body: { type: "string" },
    deeper: { type: "string" },
    covered: { type: "array", items: { type: "string" } },
    experiment: { type: "string" },
  },
};

const fake = (format: ReadFormat, date: string): DailyRead => ({
  format,
  title: "Cold food smells less, so it goes down easier",
  body: "Smell depends on molecules floating off your food, and heat launches far more of them. That's why a bowl of hot chicken can be unbearable while the same chicken, cold from the fridge, is fine.\n\nTonight, try cold soba noodles with sesame, cucumber and leftover salmon. It takes ten minutes, there's almost no cooking smell, and the salmon brings protein and DHA along with it. If the kitchen itself is the problem, eat somewhere else in the house.",
  deeper: "Your nose may not be picking up more than it used to. When researchers test pregnant women, most detect faint smells about as well as anyone else; what changes is how strong and unpleasant some smells feel.\n\nThat's useful, because it means you can work on the smell and leave the food alone. Lids, an open window and food at room temperature all help.",
  covered: [`Sample fact for ${date}`],
  experiment: format === "experiment" ? "Eat one cold meal a day for 3 days" : "",
});

/** What the model may see for each reader. The partner's version never includes body data or what she told Ask. */
export function contextFor(role: Role, context: unknown): Record<string, any> {
  const c = { ...((context && typeof context === "object" ? context : {}) as Record<string, any>) };
  if (role !== "me") delete c.body;
  return c;
}

/** Earlier reads for this reader, newest first, including the long articles from before Dec 2026 (which both could open). */
async function pastReads(date: string, role: Role): Promise<PastRead[]> {
  const [mine, old] = await Promise.all([
    q<{ date: string; content: DailyRead }>("SELECT date::text AS date, content FROM daily_reads WHERE role=$1 AND date < $2 ORDER BY date DESC LIMIT 90", [role, date]),
    q<{ date: string; content: { title?: string; takeaways?: string[]; sections?: { heading: string }[] } }>("SELECT date::text AS date, content FROM deep_dives WHERE date < $1 ORDER BY date DESC LIMIT 30", [date]),
  ]);
  return [
    ...mine.rows.map((r) => ({ date: r.date, format: r.content.format, title: r.content.title, covered: r.content.covered ?? [], experiment: r.content.experiment })),
    ...old.rows.map((r) => ({ date: r.date, format: null, title: r.content.title ?? "", covered: [...(r.content.takeaways ?? []), ...(r.content.sections ?? []).map((s) => s.heading)] })),
  ];
}

/**
 * POST /api/deep-dive {date, key, context} → DailyRead
 * One short read per day and reader, cached; written again only if the key changes (or refresh=true).
 */
export default route(async (req: VercelRequest) => {
  method(req, "POST");
  const { role } = await requireRole(req);
  const { date, key, context, refresh } = req.body ?? {};
  if (!isISODate(date)) throw new HttpError(400, "Missing date.");

  if (!refresh) {
    const cached = await q<{ key: string; content: DailyRead }>("SELECT key, content FROM daily_reads WHERE date=$1 AND role=$2", [date, role]);
    const hit = cached.rows[0];
    if (hit && hit.key === String(key) && isComplete(hit.content)) return { ...hit.content, cached: true };
  }

  const ctx = contextFor(role, context);
  const past = await pastReads(date, role);
  const visit = Array.isArray(ctx.upcomingAppointments) ? ctx.upcomingAppointments.find((a: any) => isISODate(a?.date) && a.date >= date) : null;
  const offered = formatsFor(date, past, { data: !!ctx.body?.dataNotes?.length, visitInDays: visit ? diffDays(visit.date, date) : null });
  const facts = role === "me" && !fakeAi() ? await loadFacts() : [];
  const brief = JSON.stringify({ ...ctx, experimentToCheck: experimentToCheck(date, past) ?? undefined }).slice(0, 60_000);
  const covered = past.flatMap((p) => [p.title, ...p.covered]).filter(Boolean).slice(0, 400);

  const write = async (fix: string[]): Promise<DailyRead> =>
    fakeAi()
      ? fake(offered[0], date)
      : askJson<DailyRead>({
          system: SYSTEM + (role === "me" ? "" : PARTNER) + factsPrompt(facts),
          schema: SCHEMA,
          effort: "high",
          maxTokens: 12000,
          content: [{ type: "text", text: `Formats on offer today (use exactly one):\n${offered.map((f) => `- ${f} (${READ_FORMATS[f].label}): ${READ_FORMATS[f].brief}`).join("\n")}\n\nalreadyCovered:\n${covered.map((c) => `- ${c}`).join("\n") || "(nothing yet)"}\n\nContext (JSON):\n${brief}${fix.length ? `\n\nYour last draft had these problems. Write a new one:\n${fix.map((p) => `- ${p}`).join("\n")}` : ""}` }],
        });

  let read = await write([]);
  const problems = fakeAi() ? [] : draftProblems(read, offered, past);
  if (problems.length) {
    console.error(`Daily read for ${date}: ${problems.length} problem(s) in the first draft; writing it again.`);
    const again = await write(problems);
    // The second draft wins unless it's unusable and the first wasn't.
    if (isComplete(again) || !isComplete(read)) read = again;
  }
  if (!isComplete(read)) throw new HttpError(502, "Today's read came out incomplete. Try again in a minute.");
  const clean: DailyRead = {
    format: read.format, title: read.title.trim(), body: read.body.trim(), deeper: read.deeper.trim(),
    covered: read.covered.filter((c) => typeof c === "string" && c.trim()).slice(0, 6).map((c) => c.trim().slice(0, 240)),
    experiment: read.format === "experiment" ? (read.experiment ?? "").trim().slice(0, 240) : "",
  };

  await q(
    `INSERT INTO daily_reads (date, role, key, content) VALUES ($1,$2,$3,$4)
     ON CONFLICT (date, role) DO UPDATE SET key=$3, content=$4, created_at=now()`,
    [date, role, String(key ?? ""), JSON.stringify(clean)],
  );
  return { ...clean, cached: false };
});
