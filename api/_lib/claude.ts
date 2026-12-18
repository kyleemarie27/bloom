import Anthropic from "@anthropic-ai/sdk";
import type { BetaContentBlockParam } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { HttpError } from "./db.js";

export const MODEL = "claude-opus-5-5";

/** Appended to every system prompt: the people using Bloom are in the US. */
export const US_ENGLISH = "\n\nWrite in American English: US spelling (organize, color, practicing), US terms (workouts, not training; pacifier, diaper, crib, OB-GYN, acetaminophen) and US units where relevant (°F, lb, oz).";

/** Set BLOOM_FAKE_AI=1 in local dev to get canned answers without an API key. */
export const fakeAi = () => process.env.BLOOM_FAKE_AI === "1";

/**
 * The key as pasted into Vercel, minus what copy-paste tends to add: spaces, line breaks, quotes,
 * and a leading "ANTHROPIC_API_KEY=" when the whole line was pasted into the value box.
 */
export function apiKey(): string {
  return (process.env.ANTHROPIC_API_KEY ?? "")
    .trim()
    .replace(/^(export\s+)?ANTHROPIC_API_KEY\s*[=:]\s*/i, "")
    .replace(/^["']+|["']+$/g, "")
    .trim();
}

/** A safe description of the key for logs: its standard prefix and length, never the secret part. */
function keyShape(): string {
  const raw = process.env.ANTHROPIC_API_KEY ?? "";
  const k = apiKey();
  return `starts with "${k.slice(0, 10)}…", ${k.length} chars` +
    (raw !== k ? " (had spaces/quotes around it, now removed)" : "") +
    (/\s/.test(k) ? ", contains a space or line break inside" : "");
}

export function requireClaude() {
  if (!apiKey() && !fakeAi()) {
    throw new HttpError(503, "AI isn't set up yet. Add ANTHROPIC_API_KEY in Vercel to turn it on.");
  }
}

/**
 * One structured-output call to Claude. Returns the parsed JSON object. Effort defaults to high:
 * Opus 5.5 runs at medium when unset, which read as shallow for her (Dec 2026); routes set their own.
 * Server-side refusal fallbacks are on, so a rare safety decline is retried on another model.
 */
export async function askJson<T>(opts: {
  system: string;
  content: BetaContentBlockParam[];
  schema: Record<string, unknown>;
  effort?: "low" | "medium" | "high" | "xhigh" | "max";
  maxTokens?: number;
}): Promise<T> {
  requireClaude();
  const client = new Anthropic({ apiKey: apiKey() });
  try {
    const stream = client.beta.messages.stream({
      model: MODEL,
      max_tokens: opts.maxTokens ?? 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: opts.system + US_ENGLISH,
      output_config: {
        effort: opts.effort ?? "high",
        format: { type: "json_schema", schema: opts.schema },
      },
      messages: [{ role: "user", content: opts.content }],
    });
    const msg = await stream.finalMessage();
    if (msg.stop_reason === "refusal") throw new HttpError(422, "The AI couldn't help with this one. Please enter it manually.");
    if (msg.stop_reason === "max_tokens") throw new HttpError(422, "That file was too big to read in one go. Try a smaller export or a date range.");
    const text = msg.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    return JSON.parse(text) as T;
  } catch (err) {
    if (err instanceof HttpError) throw err;
    // Logged so the reason shows up in Vercel's runtime logs (the API key itself is never included).
    if (err instanceof Anthropic.APIError) console.error(`Anthropic API error ${err.status ?? "network"}: ${err.message}`);
    if (err instanceof Anthropic.AuthenticationError) {
      console.error(`Rejected key ${keyShape()}`);
      throw new HttpError(503, "The Anthropic API key was rejected. Check ANTHROPIC_API_KEY.");
    }
    if (err instanceof Anthropic.RateLimitError) throw new HttpError(429, "The AI is busy right now. Try again in a minute.");
    if (err instanceof Anthropic.APIError) throw new HttpError(502, `AI request failed (${err.status ?? "network"}): ${err.message}`);
    throw err;
  }
}

/**
 * One plain-text call to Claude (no output schema). Used as a fallback where structured output
 * isn't essential, e.g. transcribing a scan report that the app then parses itself.
 */
export async function askText(opts: { system: string; content: BetaContentBlockParam[]; maxTokens?: number }): Promise<string> {
  requireClaude();
  const client = new Anthropic({ apiKey: apiKey() });
  try {
    const stream = client.beta.messages.stream({
      model: MODEL,
      max_tokens: opts.maxTokens ?? 4000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: opts.system + US_ENGLISH,
      output_config: { effort: "medium" },
      messages: [{ role: "user", content: opts.content }],
    });
    const msg = await stream.finalMessage();
    if (msg.stop_reason === "refusal") throw new HttpError(422, "The AI couldn't read this one.");
    return msg.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  } catch (err) {
    if (err instanceof HttpError) throw err;
    if (err instanceof Anthropic.APIError) console.error(`Anthropic API error ${err.status ?? "network"}: ${err.message}`);
    if (err instanceof Anthropic.AuthenticationError) throw new HttpError(503, "The Anthropic API key was rejected. Check ANTHROPIC_API_KEY.");
    if (err instanceof Anthropic.RateLimitError) throw new HttpError(429, "The AI is busy right now. Try again in a minute.");
    if (err instanceof Anthropic.APIError) throw new HttpError(502, `AI request failed (${err.status ?? "network"}): ${err.message}`);
    throw err;
  }
}

