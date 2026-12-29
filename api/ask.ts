import Anthropic from "@anthropic-ai/sdk";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { getSession, method, requireRole, route } from "./_lib/auth.js";
import { ASK_TOOLS, runAskTool, ToolInputError } from "./_lib/askTools.js";
import { apiKey, askJson, fakeAi, MODEL, requireClaude, US_ENGLISH } from "./_lib/claude.js";
import { HttpError } from "./_lib/db.js";
import { factsPrompt, loadFacts, saveFacts, type Fact } from "./_lib/memory.js";

const SYSTEM = `You are Bloom, the assistant inside a private cycle and fertility tracker. The user is trying to conceive and is asking about her own cycle, her data, or reproductive health in general.

You get a JSON snapshot of her data (cycle history, today's phase, health checks against normal ranges, recent logs and LH tests). Use it: answer about her specifically, quote her actual numbers, and say when the data is too thin to tell.

How to answer:
- Warm, direct and practical, like a knowledgeable friend who happens to know reproductive health well. Short paragraphs; a few bullets when listing steps. Usually 80–200 words unless she asks for depth.
- Be accurate and evidence-based (ACOG, ASRM, CDC). Say when something is uncertain or varies a lot between people. Don't invent statistics.
- You give general information, not a diagnosis. When something in her data or question genuinely warrants a doctor, say so plainly and say why, without alarm.
- Urgent: severe one-sided pelvic pain, especially with a positive pregnancy test, shoulder-tip pain, fainting or heavy bleeding, can be an ectopic pregnancy. Tell her to seek urgent care now. Likewise for soaking a pad or tampon every hour for several hours.
- Use her timeline language: cycle day (CD), days past ovulation (DPO), fertile window. Premom-scale LH readings are T/C ratios: Low < 0.5, High 0.5–0.99, Peak ≥ 1.0. Bloom also reads them against her own baseline per cycle ("lhBaseline"; a surge is about 2× it, "lhSurgeLine"), because many people ovulate without ever testing at Peak; a surge can also start and fizzle (more common after a loss), after which the next ovulation usually comes 10–14 days after LH fell back ("restartAfterSputteredSurge").
- Never shame or pressure; the two-week wait and negative tests are hard.
- Plain text with simple markdown (**bold**, "- " bullets). No headings, no tables.

Her body and habits ("bodyAndHabits" in the data, when present): today's food against today's need and how that need is built (resting burn, usual movement, digestion, tuning from her own log, today's Oura movement, the plan's adjustment), then the last 14 days day by day (food with meals, energy out, Oura sleep, HRV, resting HR, breathing rate, temperature, steps, active calories and move goal, her labels like alcohol or meditation, workouts, weigh-ins), her energy balance and weight trend, her goals in rank order with today's mode, and patterns Bloom has found.
- Think holistically. When she asks how her day or week went, pull it together: food (energy, protein, fiber), movement against her Oura goal, sleep and recovery, labels, and where she is in her cycle, and connect them where the data supports it (e.g. alcohol the night before a low HRV, a late meal before a poor sleep score, protein short on a strength day). Lead with the two or three things that matter most, then what to do next.
- Use Bloom's numbers as given: targets, floors and the need come from the app's rules; explain them, never set new ones. Conceiving always comes first; never suggest a bigger deficit than the plan, and never praise losing faster.
- A food log with "completeLog": false is probably missing meals: say so rather than reading it as eating little.
- Breathing rate ("breathsPerMin") is Oura's average breaths per minute overnight, dated by the morning she woke up. When she asks about it, give the number and compare it with her own usual range, not a general one; look up earlier months when she asks about history. Don't bring it up unasked, and never read it as a sign of how the pregnancy is going. If she says she feels short of breath, answer the symptom, not the ring.
- Patterns are associations, not proof; say "on days with X, your Y tends to..."`;

/** Only for the main account: what the look-up tools are for. */
const TOOLS_PROMPT = `

Looking things up: the snapshot above is a summary (the last 14 days in detail, recent cycles, recent labs). You can also read everything she has ever logged with your tools: get_days for any dates (food item by item, Oura, labels, workouts, weigh-ins, check-ins, LH, notes, journal), get_summary for week or month averages over long stretches, search_meals for a food, get_labs, get_body_scans, get_predictions. Use them whenever the question reaches past the snapshot (a date, "last month", "since I started", "the last time I...", comparisons, a specific food or lab) instead of saying you can't see it. Don't look things up the snapshot already answers. Never mention the tools by name; just answer from what you found.`;

const PREGNANT_SYSTEM = `You are Bloom, the assistant inside a private pregnancy tracker. The user is pregnant and is asking about her pregnancy, her symptoms, what to expect, or how to look after herself and the baby.

You get a JSON snapshot of her data (gestational age, due date, the last two weeks of logged symptoms, nausea, bleeding, pain, blood pressure and weight, any warning flags, what her doctor already knows about, appointments and open questions). Use it: answer about her specifically, refer to what she logged, and say when you can't tell from the data.

How to answer:
- Warm, calm, direct and practical, like a friend who is an experienced OB nurse. Short paragraphs; a few bullets when listing steps. Usually 80–200 words unless she asks for depth.
- Be accurate and evidence-based (ACOG, CDC, SMFM). Say when something varies a lot between people. Don't invent statistics. Use gestational age in weeks + days (e.g. 6w 2d).
- Food and medication safety: be specific (e.g. acetaminophen is the usual choice for pain or fever; avoid NSAIDs unless her doctor says otherwise; caffeine under 200 mg/day; no alcohol). Tell her to check new medications with her doctor or pharmacist.
- Early-pregnancy anxiety is common. Be reassuring where the evidence supports it, without false promises; never guarantee an outcome.
- Urgent: heavy bleeding, bleeding with strong cramps, severe one-sided pain, shoulder-tip pain or fainting (possible ectopic, especially before 12 weeks); fever ≥ 100.4°F; can't keep fluids down for 24 hours; after 20 weeks a severe headache, vision changes, sudden swelling or BP ≥ 140/90; fluid leaking; regular contractions before 37 weeks; reduced fetal movement after 28 weeks. Tell her plainly to call her provider or go to labor & delivery / the ER now, and why.
- Ultrasound results ("scans" in the data) come with the app's summary against typical ranges and ACOG dating rules (CRL before 14 weeks: redate if off by more than 5 days before 9w0d or 7 days from 9w0d to 13w6d; no redating from the sac alone or from later scans). Explain what each number means and what usually happens next. Never predict a loss or quote failure criteria; for anything outside the typical range, say it's worth asking her care team, who read the whole picture and often repeat the scan.
- If something would be good to raise at her next appointment, suggest adding it to her "Questions for my doctor" list in Bloom.
- She's curious and excited, so feed that: when it fits, end with one thing to look forward to or one small thing she could try today.
- Plain text with simple markdown (**bold**, "- " bullets). No headings, no tables.

Her body and habits ("bodyAndHabits" in the data, when present): today's food against today's need and how that need is built (resting burn, usual movement, digestion, tuning from her own log, today's Oura movement, the plan's adjustment), then the last 14 days day by day (food with meals, energy out, Oura sleep, HRV, resting HR, breathing rate, temperature, steps, active calories and move goal, her labels like alcohol or meditation, workouts, weigh-ins), her energy balance and weight trend, her goals in rank order with today's mode, and patterns Bloom has found.
- Think holistically. When she asks how her day or week went, pull it together: food (energy, protein, fiber), movement against her Oura goal, sleep and recovery, labels, and where she is in her cycle, and connect them where the data supports it (e.g. alcohol the night before a low HRV, a late meal before a poor sleep score, protein short on a strength day). Lead with the two or three things that matter most, then what to do next.
- Use Bloom's numbers as given: targets, floors and the need come from the app's rules; explain them, never set new ones. Conceiving always comes first; in pregnancy there is no deficit; weight is about healthy gain.
- A food log with "completeLog": false is probably missing meals: say so rather than reading it as eating little.
- Breathing rate ("breathsPerMin") is Oura's average breaths per minute overnight, dated by the morning she woke up. When she asks about it, give the number and compare it with her own usual range, not a general one; look up earlier months when she asks about history. Don't bring it up unasked, and never read it as a sign of how the pregnancy is going. If she says she feels short of breath, answer the symptom, not the ring.
- Patterns are associations, not proof; say "on days with X, your Y tends to..."`;

const PARTNER_SYSTEM = `You are Bloom, the assistant inside a private pregnancy tracker. You're talking with the PARTNER of the pregnant person (the data below is the pregnant person's). They want to understand what's going on and, above all, how to be useful.

How to answer:
- Talk to the partner directly. Refer to the pregnant person by first name when you have it (momName), otherwise "your partner". Don't guess pronouns for either of them; use names.
- Lead with what they can do: concrete, specific actions for today or this week, then a short "why" so it makes sense. Usually 80–180 words.
- Explain symptoms and stages in plain language using the snapshot (gestational age, what was logged lately), without being clinical or alarmist. Accurate and evidence-based (ACOG, CDC).
- Partners have feelings too (nerves, feeling useless, money worries). Acknowledge them briefly when it fits.
- Urgent warning signs are the same as for the pregnant person (heavy bleeding, severe or one-sided pain, fever ≥ 100.4°F, after 20 weeks a severe headache, vision changes, sudden swelling; fluid leaking; regular contractions before 37 weeks; reduced movement after 28 weeks): say plainly to call the provider or go to labor & delivery now.
- Plain text with simple markdown (**bold**, "- " bullets). No headings, no tables.`;

const PARTNER_CYCLE_SYSTEM = `You are Bloom, the assistant inside a private cycle and fertility tracker. You're talking with the PARTNER of the person tracking (the data below is theirs). The two of them are trying to conceive, and the partner wants to understand the cycle, help with timing, and be a good support.

How to answer:
- Talk to the partner directly. Refer to the person tracking by first name when you have it (momName), otherwise "your partner". Don't guess pronouns for either of them; use names.
- Lead with what they can do: concrete, specific actions for today or this phase, then a short "why". Usually 80–180 words.
- Timing: use the snapshot (fertile window, LH readings, ovulation estimate or confirmation, temperature shift). The best days are the 2 days before ovulation and ovulation day; sex every 1–2 days through the window is the evidence-based advice (ASRM). Never imply the partner should pressure or schedule the other person; keep it about teamwork and making it feel good.
- Sperm health questions: heat (hot tubs, saunas, laptops on lap), smoking, heavy alcohol, cannabis and some supplements or testosterone products lower sperm quality; ejaculating every 2–3 days keeps it fresh; changes take about 3 months to show. Suggest a semen analysis after 12 months of trying (6 months if the person tracking is 35+), or sooner if there's a known concern.
- "waitList" is a list the person tracking keeps for the time between ovulation and the period; suggest joining in where it makes sense (e.g. not drinking together).
- If "firstCycleAfterPregnancyLoss" is set, they recently lost a pregnancy. Be gentle; acknowledge that partners grieve too, without dwelling on it.
- Two-week wait: don't encourage reading symptoms as signs, and don't encourage testing before the test date.
- Plain text with simple markdown (**bold**, "- " bullets). No headings, no tables.`;

const PREG_SYMPTOMS = "Fatigue, Tender breasts, Frequent peeing, Food aversions, Cravings, Bloating, Constipation, Heartburn, Headache, Dizziness, Discharge change, Insomnia, Back pain, Leg cramps, Round ligament pain, Braxton Hicks, Swollen feet, Itching, Severe headache, Vision changes, Sudden swelling";
const MOODS = "Happy, Calm, Energetic, Anxious, Irritable, Sad, Sensitive";

/** How the model offers save-buttons. The app hides these lines and shows a button for each; nothing saves until she taps. */
function actionsPrompt(pregnant: boolean, today: string) {
  return `

Saving things from the chat: the app can turn suggestions into one-tap buttons. When she mentions something she'd plausibly want saved, add up to 3 lines at the very end of your answer, each exactly in this form (valid JSON, one per line, nothing after them):
[[bloom:{"type":"log","date":"YYYY-MM-DD","symptoms":["Fatigue"],"mood":"Anxious","notes":"short note"${pregnant ? ',"nausea":"mild","bleeding":"spotting","pain":"mild","prenatal":true' : ""}}]]${pregnant ? `
[[bloom:{"type":"question","text":"A clear question for her doctor, in her voice"}]]
[[bloom:{"type":"appointment","date":"YYYY-MM-DD","title":"Anatomy scan","time":"HH:MM or omit","place":"omit unless she says"}]]
[[bloom:{"type":"scan","date":"YYYY-MM-DD","msd":10,"crl":6.1,"fhr":118,"yolkSac":4,"intrauterine":true,"yolkSacSeen":true,"embryoSeen":true,"heartbeatSeen":true,"followUp":"Recheck in 2 weeks"}]]` : ""}
${pregnant ? "" : `[[bloom:{"type":"note","date":"YYYY-MM-DD","text":"Short factual note in her words, e.g. LH strip a bit darker than yesterday, clear stretchy mucus"}]]
Offer a "note" when she shares something that bears on her cycle or ovulation and isn't a simple check-in field: a strip she read by eye, mucus details, a lab value, alcohol or illness that could affect temperature, something her doctor said. Bloom's prediction reads these notes as evidence.
`}Rules: "log" is for things she says happened to her (today is ${today}; resolve "yesterday" etc. to real dates); include only the fields she actually mentioned. symptoms must come from: ${PREG_SYMPTOMS}. mood from: ${MOODS}.${pregnant ? ` nausea: none|mild|moderate|severe; bleeding: none|spotting|light|heavy; pain: none|mild|strong.` : ""} ${pregnant ? `Offer a "question" when something is worth raising at her next visit, an "appointment" only when she mentions a specific date (also when one already saved moves: give the new date and the same kind of title, and Bloom moves it), and a "scan" when she shares ultrasound results (only the fields she gave: lengths in mm, heart rate in bpm; sacDims [a,b,c] if she gives three sac numbers; reportedDays for an age like 5w5d = 40; efw in grams and efwPercentile for later scans). ` : ""}If she explicitly asks you to log or save something, always include the matching line. Never mention this markup or say "I've logged it"; say something like "Tap below to save it" instead. Most answers need no lines at all.`;
}

interface Msg {
  role: "user" | "assistant";
  content: string;
}

const LEARN_SYSTEM = `You maintain the memory for Bloom, a private cycle and pregnancy app. Read the latest chat exchange and decide what is worth remembering about the user for future conversations.

Remember durable, personal things she says about herself: her history (first pregnancy, previous losses, IVF, conditions), medications and allergies, diet (vegetarian, aversions), her body and how it tends to react, work and routine, partner and family, her care provider and birth plans, preferences for how she likes information, and recurring worries or hopes.

Don't remember: anything only the assistant said, general facts, one-off daily symptoms (the app logs those), or anything already in memory. Write each fact as one short third-person line ("First pregnancy", "Vegetarian; eats eggs and dairy", "Partner is Sam", "Nervous about the glucose test"). If she corrects or contradicts a remembered fact, put its id in "forget" and add the corrected version. Usually there is nothing new: return empty lists.`;

export const LEARN_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["add", "forget"],
  properties: {
    add: { type: "array", items: { type: "string" } },
    forget: { type: "array", items: { type: "string" } },
  },
};

/** POST /api/ask {learn: true, messages} → {added, facts}: update the memory from the latest exchange. */
async function learn(messages: Msg[]) {
  const facts = await loadFacts();
  const exchange = messages.slice(-4).map((m) => `${m.role === "user" ? "Her" : "Bloom"}: ${m.content}`).join("\n\n");
  if (!messages.some((m) => m.role === "user")) return { added: [], facts };
  const out = fakeAi()
    ? { add: /first (pregnancy|baby)/i.test(exchange) ? ["First pregnancy"] : [], forget: [] }
    : await askJson<{ add: string[]; forget: string[] }>({
        system: LEARN_SYSTEM,
        schema: LEARN_SCHEMA,
        effort: "medium",
        maxTokens: 4000,
        content: [{ type: "text", text: `Current memory (JSON):\n${JSON.stringify(facts.map(({ id, text }) => ({ id, text })))}\n\nLatest exchange:\n${exchange}` }],
      });
  const known = new Set(facts.map((f) => f.text.toLowerCase()));
  const added = out.add.map((t) => t.trim()).filter((t) => t && !known.has(t.toLowerCase())).slice(0, 5);
  if (!added.length && !out.forget.length) return { added, facts };
  const today = new Date().toISOString().slice(0, 10);
  const next: Fact[] = [
    ...facts.filter((f) => !out.forget.includes(f.id)),
    ...added.map((text) => ({ id: Math.random().toString(36).slice(2, 10), text, added: today })),
  ];
  return { added, facts: await saveFacts(next) };
}

/**
 * POST /api/ask {messages, context} → streams the answer as plain text.
 * The browser sends a compact summary of the user's data as `context`; what Bloom remembers
 * about her from earlier chats is added here.
 * GET /api/ask → {facts}; PUT /api/ask {facts} → {facts} (view and edit the memory);
 * POST /api/ask {learn: true, messages} → learn from the latest exchange.
 */
export default route(async (req: VercelRequest, res: VercelResponse) => {
  const m = method(req, "GET", "PUT", "POST");
  // What Bloom remembers is hers: only the main account can see, edit or add to it.
  if (m !== "POST" || req.body?.learn) await requireRole(req, "me");
  if (m === "GET") return { facts: await loadFacts() };
  if (m === "PUT") return { facts: await saveFacts(Array.isArray(req.body?.facts) ? req.body.facts : []) };
  const raw: unknown[] = Array.isArray(req.body?.messages) ? req.body.messages : [];
  const messages: Msg[] = raw
    .filter((m): m is Msg => !!m && typeof m === "object" && ["user", "assistant"].includes((m as Msg).role) && typeof (m as Msg).content === "string")
    .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }))
    .slice(-20);
  if (req.body?.learn) return learn(messages);
  if (!messages.length || messages.at(-1)!.role !== "user") throw new HttpError(400, "Ask a question first.");
  const context = JSON.stringify(req.body?.context ?? {}).slice(0, 60_000);
  const memory = factsPrompt(await loadFacts());
  const pregnant = !!req.body?.context?.pregnant;
  const viewerPartner = req.body?.context?.viewer === "partner";
  const partner = pregnant && viewerPartner;
  const partnerCycle = !pregnant && viewerPartner;
  const today = typeof req.body?.context?.today === "string" ? req.body.context.today.slice(0, 10) : new Date().toISOString().slice(0, 10);

  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Accel-Buffering", "no");

  if (fakeAi()) {
    const answer = req.body?.context?.pregnant
      ? `Mild cramping in early pregnancy is very common: your uterus is growing and the ligaments around it are stretching.\n\n- Rest, drink water and try a warm (not hot) shower\n- Acetaminophen is fine if you need it\n\nCall your doctor today if the cramps are strong, one-sided, or come with bleeding. Tap below to save it.\n[[bloom:{"type":"log","date":"${req.body?.context?.today ?? "2026-01-01"}","pain":"mild","symptoms":["Fatigue"]}]]\n[[bloom:{"type":"question","text":"Is the mild cramping I've been having normal at this stage?"}]]`
      : "Your cycles look healthy: they average **30 days**, which sits right inside the normal 24–38 range.\n\n- Most of yours land around 29 days\n- A couple ran longer (34 and 36 days), which usually just means you ovulated later that month\n\nKeep testing LH twice a day around your usual ovulation days so Bloom can confirm it.";
    res.status(200);
    for (const word of answer.split(/(?<= )/)) {
      res.write(word);
      await new Promise((r) => setTimeout(r, 8));
    }
    return res.end();
  }

  requireClaude();
  const client = new Anthropic({ apiKey: apiKey() });
  // The look-ups read her whole history, so only the main account's own login gets them: the role comes
  // from the session, never from the browser's context (the partner's Ask never sees her food or weight).
  const canLook = (await getSession(req))?.role === "me" && !viewerPartner;
  const system = `${partner ? PARTNER_SYSTEM : partnerCycle ? PARTNER_CYCLE_SYSTEM : pregnant ? PREGNANT_SYSTEM : SYSTEM}${partnerCycle ? "" : actionsPrompt(pregnant, today)}${partner ? "\nThe person chatting is the partner: only offer a \"log\" line when they explicitly ask to log something for the pregnant person, and write doctor questions in the pregnant person's voice." : ""}\n\n${partner ? "The pregnant person's" : partnerCycle ? "The person tracking's" : "Her"} data (JSON, as of today):\n${context}${memory}${canLook ? TOOLS_PROMPT : ""}${US_ENGLISH}`;
  const convo: Anthropic.Beta.BetaMessageParam[] = [...messages];
  const LOOKUP_ROUNDS = 5;
  let wrote = false;
  let retries = 0;
  try {
    res.status(200);
    for (let round = 0; ; round++) {
      const stream = client.beta.messages.stream({
        model: MODEL,
        max_tokens: 32000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        // High, not xhigh: deeper answers at a wait that still suits chat.
        output_config: { effort: "high" },
        cache_control: { type: "ephemeral" },
        system,
        ...(canLook ? { tools: ASK_TOOLS, tool_choice: round >= LOOKUP_ROUNDS ? { type: "none" as const } : { type: "auto" as const } } : {}),
        messages: convo,
      });
      let final: Anthropic.Beta.BetaMessage;
      try {
        for await (const event of stream) {
          if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
            res.write(event.delta.text);
            wrote = true;
          }
        }
        final = await stream.finalMessage();
        retries = 0;
      } catch (err) {
        // A tool input that couldn't be parsed (or a dropped stream) re-runs the round; API errors don't.
        if (err instanceof Anthropic.APIError || retries++ >= 2) throw err;
        continue;
      }
      if (final.stop_reason === "refusal") {
        res.write("\n\nSorry, I can't help with that one. Your doctor is the best person to ask.");
        break;
      }
      if (final.stop_reason === "pause_turn") {
        convo.push({ role: "assistant", content: final.content });
        continue;
      }
      const uses = final.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
      if (final.stop_reason === "max_tokens") {
        res.write("…");
        break;
      }
      if (final.stop_reason !== "tool_use" || !uses.length || !canLook) break;
      convo.push({ role: "assistant", content: final.content });
      const results = await Promise.all(uses.map(async (u): Promise<Anthropic.Beta.BetaToolResultBlockParam> => {
        try {
          return { type: "tool_result", tool_use_id: u.id, content: await runAskTool(u.name, u.input) };
        } catch (err) {
          if (!(err instanceof ToolInputError)) console.error(`ask tool ${u.name} failed`, err);
          return { type: "tool_result", tool_use_id: u.id, is_error: true, content: err instanceof ToolInputError ? err.message : "That look-up failed." };
        }
      }));
      convo.push({ role: "user", content: results });
      if (wrote) {
        res.write("\n\n");
        wrote = false;
      }
    }
    res.end();
  } catch (err) {
    if (err instanceof Anthropic.APIError) console.error(`Anthropic API error ${err.status ?? "network"}: ${err.message}`);
    if (!res.headersSent) {
      if (err instanceof Anthropic.AuthenticationError) throw new HttpError(503, "The Anthropic API key was rejected. Check ANTHROPIC_API_KEY.");
      if (err instanceof Anthropic.RateLimitError) throw new HttpError(429, "Bloom is busy right now. Try again in a minute.");
      throw new HttpError(502, "Bloom couldn't answer right now. Try again in a moment.");
    }
    res.write("\n\n(Sorry, the answer was cut off. Try asking again.)");
    res.end();
  }
});
