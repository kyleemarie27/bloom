# Bloom: notes for Claude Code

Bloom is a private health app for one person (Kylee) and her partner: cycle and fertility tracking, pregnancy mode, and (per `docs/PRD.md`) a goal engine with weight, DEXA, food, labs, history and a coach. We are extending it, not starting over. Read `docs/PRD.md` before building a phase, and build only the phase asked for.

## Stack

- **Web app:** React 19 + Vite, installed as a PWA. A tiny hash router (`#/today`, `#/settings`, ...) in `src/lib/store.tsx`; all client state in the same store.
- **API:** Vercel serverless functions in `api/*.ts` (Node, TypeScript). `scripts/dev-api.ts` serves them locally.
- **Database:** Neon Postgres via `pg`. The schema is one SQL string in `api/_lib/schema.ts`, applied on the first query of every cold start, so every change is `CREATE TABLE IF NOT EXISTS` / `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`. There are no migrations to run.
- **AI:** Claude via `@anthropic-ai/sdk`, only ever called from the server (`api/_lib/claude.ts`). `BLOOM_FAKE_AI=1` makes AI screens work without a key.
- **Tests:** Vitest (`tests/*.test.ts`), mostly against the pure functions in `shared/`.

## Folder map

```
api/              One file per Vercel function. Keep the count at 12 or fewer (Hobby plan limit):
                  add new endpoints as a query flag on an existing file plus a rewrite in
                  vercel.json (see /api/oura/* → /api/logs?oura=*, /api/body/* → /api/logs?body=*,
                  /api/goals → /api/settings?goals=1)
                  and mirror the rewrite in scripts/dev-api.ts.
api/_lib/         Server-only helpers: auth (sessions, roles), db, schema, claude, predict, oura,
                  body (weight, DEXA, workouts, Apple Health), food, targets, goals.
shared/           Pure engines used by both browser and server: cycle, pregnancy, labs, scans,
                  wearable, goals, body, workouts, food, targets. No I/O here.
src/pages/        One component per screen (Today, Settings, Insights, Calendar, ...).
src/components/   Cards and sheets used by the pages.
src/content/      Hand-written wording (phases, invitations, pregnancy guide). Edit freely.
src/lib/          Client store, API client, importers, Ask context.
tests/            Unit tests.
docs/PRD.md       The plan: goals, guardrails, modules, phases and their "done when" checks.
outputs/          Screenshots and guides for Kylee (outputs/screenshots/NN-name.png).
```

## Rules

1. **Hard health limits live in `shared/` code with unit tests.** Calorie and protein floors, the deficit size, the 0.5 lb/week rate cap, which cycle phases allow a deficit, the hard stops (positive test, pregnancy, loss): all of it is computed by `shared/goals.ts` (and later modules in `shared/`), never by a prompt. AI output is always clamped to those limits on the server before it is saved or shown. A prompt may explain a limit; it can never set one. Same split as `api/_lib/predict.ts`: code owns the facts, Claude writes the words.
2. **Goal 1 always wins.** Conceiving and carrying a pregnancy outranks everything, whatever order the goals are shown in. A higher goal can pause a lower one, never the reverse. Every screen and prompt reads the mode from `goalState()` instead of working it out again.
3. **Review before save, for every AI read.** A photo, PDF, dictated meal or pasted report read by AI is shown to Kylee as editable rows first; nothing is written to the database until she taps save. Imports carry `source` and `batch_id` so they can be undone.
4. **Ty is a full partner in the doctor and care side; her body data stays hers.** Kylee wants Ty to carry half the mental load: he sees and can act on everything about doctors and care — appointments, doctor questions, ultrasound scans, lab results, medical history, the care team, visit packets and the vitals logged for visits (pregnancy weight and blood pressure included) — so he can make calls and schedule. Weight, food, workouts, DEXA, goals, tags and the day story stay hers: routes that return them call `requireRole(req, "me")` (partner gets 403), the shared `GET /api/logs` strips them for the partner, and the partner's Ask and Today never receive them in context. New care routes are shared by default; new body routes are private. Add a test either way.
5. **No diagnosis.** Results are described as "typical", "good to know" or "worth asking about". Suggested tests are questions for her doctor, never orders.
6. **Tone.** No red numbers, no "over budget", no praise for losing faster than the cap. Plain, warm, short.

## Before saying a phase is done

- Run `npm test` and `npm run typecheck`; both must pass.
- Tick every "done when" check for the phase in `docs/PRD.md`, with screenshots in `outputs/screenshots/` for anything visible.
- List anything in the PRD that turned out wrong or unclear.

## Running locally

```bash
npm install
cp .env.example .env.local   # DATABASE_URL to any Postgres, APP_PASSWORD, optionally BLOOM_FAKE_AI=1
npm run dev                  # web on :5173, API on :3001
```
