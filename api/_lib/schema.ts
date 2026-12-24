// Applied automatically on first API call, so there is no manual database setup step.
export const SCHEMA = `
-- Bloom schema. Applied automatically on first API call (see api/_lib/db.ts); kept here for reference.
CREATE TABLE IF NOT EXISTS import_batches (
  id          SERIAL PRIMARY KEY,
  source      TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  counts      JSONB NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS day_logs (
  date            DATE PRIMARY KEY,
  flow            TEXT CHECK (flow IN ('none','spotting','light','medium','heavy')),
  intercourse     BOOLEAN,
  symptoms        TEXT[],
  mood            TEXT,
  cervical_mucus  TEXT CHECK (cervical_mucus IN ('dry','sticky','creamy','watery','egg_white')),
  bbt             NUMERIC(5,2),
  pregnancy_test  TEXT CHECK (pregnancy_test IN ('negative','positive','faint')),
  notes           TEXT,
  source          TEXT NOT NULL DEFAULT 'manual',
  batch_id        INTEGER REFERENCES import_batches(id) ON DELETE SET NULL,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS lh_tests (
  id          SERIAL PRIMARY KEY,
  date        DATE NOT NULL,
  taken_at    TEXT,
  ratio       NUMERIC(4,2),
  level       TEXT NOT NULL CHECK (level IN ('low','high','peak')),
  ai_ratio    NUMERIC(4,2),
  ai_level    TEXT,
  photo       BYTEA,
  source      TEXT NOT NULL DEFAULT 'manual',
  batch_id    INTEGER REFERENCES import_batches(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS lh_tests_date ON lh_tests(date);

-- Added later: a day an app (e.g. Premom) or the user marked as confirmed ovulation.
ALTER TABLE day_logs ADD COLUMN IF NOT EXISTS ovulation BOOLEAN;

-- Added for pregnancy mode: nausea, bleeding, blood pressure and the rest, as one JSON object.
ALTER TABLE day_logs ADD COLUMN IF NOT EXISTS preg JSONB;

CREATE TABLE IF NOT EXISTS daily_notes (
  date        DATE PRIMARY KEY,
  phase       TEXT,
  ai_line     TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Added for pregnancy mode: today's plan (to-dos, the partner's move, questions to ask), next to the line.
ALTER TABLE daily_notes ADD COLUMN IF NOT EXISTS extra JSONB;

-- Added for pregnancy mode: the daily deep-dive article, written once per day.
CREATE TABLE IF NOT EXISTS deep_dives (
  date        DATE PRIMARY KEY,
  key         TEXT,
  content     JSONB NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- The short daily read (Dec 2026), one per reader: hers can use her food and sleep, the partner's never does.
-- deep_dives stays as the memory of what the older, longer articles covered.
CREATE TABLE IF NOT EXISTS daily_reads (
  date        DATE NOT NULL,
  role        TEXT NOT NULL,
  key         TEXT,
  content     JSONB NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (date, role)
);

-- Added for keepsakes: answers to the daily question, and one bump photo per pregnancy week.
-- preg is the pregnancy's positive-test date, so a later pregnancy starts with a fresh album.
CREATE TABLE IF NOT EXISTS journal (
  date        DATE PRIMARY KEY,
  prompt      TEXT NOT NULL,
  answer      TEXT NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS bump_photos (
  preg        DATE NOT NULL,
  week        INTEGER NOT NULL,
  date        DATE NOT NULL,
  photo       BYTEA NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (preg, week)
);

-- Added with separate logins: the partner writes their own answers. Each person has one answer per day.
ALTER TABLE journal ADD COLUMN IF NOT EXISTS author TEXT NOT NULL DEFAULT 'me';
ALTER TABLE journal DROP CONSTRAINT IF EXISTS journal_pkey;
CREATE UNIQUE INDEX IF NOT EXISTS journal_date_author ON journal(date, author);

-- Logins. role is 'me' or 'partner'; hash is scrypt. Without a 'me' row, APP_PASSWORD works as hers.
CREATE TABLE IF NOT EXISTS accounts (
  role        TEXT PRIMARY KEY CHECK (role IN ('me','partner')),
  hash        TEXT NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One row per signed-in device. id_hash is a SHA-256 of the cookie, so a database leak can't be replayed.
CREATE TABLE IF NOT EXISTS sessions (
  id_hash     TEXT PRIMARY KEY,
  role        TEXT NOT NULL,
  label       TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen   TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at  TIMESTAMPTZ NOT NULL
);

-- Wrong passwords, to pause logins after too many guesses.
CREATE TABLE IF NOT EXISTS login_attempts (
  ip  TEXT NOT NULL,
  at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS login_attempts_at ON login_attempts(at);

-- Added with Oura: one row per night (dated by the morning you woke), synced once a day.
CREATE TABLE IF NOT EXISTS wearable_days (
  date        DATE PRIMARY KEY,
  temp_dev    NUMERIC(4,2),
  rhr         INTEGER,
  hrv         NUMERIC(6,1),
  source      TEXT NOT NULL DEFAULT 'oura',
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Added with the Daily Duel: one shared set of questions per day, and each person's picks.
CREATE TABLE IF NOT EXISTS duel_days (
  date        DATE PRIMARY KEY,
  content     JSONB NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS duel_picks (
  date        DATE NOT NULL,
  author      TEXT NOT NULL CHECK (author IN ('me','partner')),
  picks       JSONB NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (date, author)
);

-- Added with dynamic predictions: everything beyond strips, check-ins and Oura that informs the prediction.
-- kind: 'note' (something she typed), 'event' (a dated observation), 'analysis' (an outside read, e.g. from her doctor).
CREATE TABLE IF NOT EXISTS evidence (
  id          SERIAL PRIMARY KEY,
  date        DATE NOT NULL,
  kind        TEXT NOT NULL,
  text        TEXT NOT NULL,
  data        JSONB,
  source      TEXT NOT NULL DEFAULT 'manual',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS evidence_date ON evidence(date);

-- Lab results, one row per test per draw. value_num when numeric, value_text otherwise; status 'pending' until final.
CREATE TABLE IF NOT EXISTS lab_results (
  id          SERIAL PRIMARY KEY,
  date        DATE NOT NULL,
  panel       TEXT,
  test        TEXT NOT NULL,
  value_num   NUMERIC,
  value_text  TEXT,
  unit        TEXT,
  ref_low     NUMERIC,
  ref_high    NUMERIC,
  flag        TEXT,
  status      TEXT NOT NULL DEFAULT 'final',
  source      TEXT NOT NULL DEFAULT 'manual',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS lab_results_date_test ON lab_results(date, test);

-- The prediction Bloom posts each morning and whenever new evidence arrives; kept as history.
CREATE TABLE IF NOT EXISTS predictions (
  id           SERIAL PRIMARY KEY,
  date         DATE NOT NULL,
  fingerprint  TEXT NOT NULL,
  content      JSONB NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS predictions_date ON predictions(date);

-- Added with measured strip readings: a fingerprint of the photo and where the lines were, so the
-- same photo always gets the same reading back.
ALTER TABLE lh_tests ADD COLUMN IF NOT EXISTS photo_hash TEXT;
ALTER TABLE lh_tests ADD COLUMN IF NOT EXISTS taps JSONB;
CREATE INDEX IF NOT EXISTS lh_tests_photo_hash ON lh_tests(photo_hash);

-- Added with the goal engine (docs/PRD.md): one row per goal, rank is the priority order.
-- target is lb for lose/maintain and % body fat for body_comp; band_* is the set point's band.
-- For weight loss, started is when it was last turned on: hard stops before it are ignored.
CREATE TABLE IF NOT EXISTS goals (
  id          SERIAL PRIMARY KEY,
  rank        INTEGER NOT NULL,
  kind        TEXT NOT NULL UNIQUE CHECK (kind IN ('conceive','lose','maintain','body_comp')),
  target      NUMERIC(5,1),
  band_low    NUMERIC(5,1),
  band_high   NUMERIC(5,1),
  active      BOOLEAN NOT NULL DEFAULT true,
  started     DATE,
  ended       DATE,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Phase 1 (docs/PRD.md): weigh-ins, DEXA scans, workouts and weekly movement goals. Main account only.
-- Several weigh-ins a day are fine; the trend uses each day's first reading (taken_at NULL = morning).
CREATE TABLE IF NOT EXISTS weights (
  id          SERIAL PRIMARY KEY,
  date        DATE NOT NULL,
  taken_at    TIMESTAMPTZ,
  lb          NUMERIC(5,1) NOT NULL,
  source      TEXT NOT NULL DEFAULT 'manual',
  batch_id    INTEGER REFERENCES import_batches(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS weights_date ON weights(date);

-- One row per DEXA scan. Pounds and percent; regions holds fat % by region and the A/G ratio.
CREATE TABLE IF NOT EXISTS body_scans (
  id              SERIAL PRIMARY KEY,
  date            DATE NOT NULL,
  provider        TEXT,
  body_fat_pct    NUMERIC(4,1),
  total_lb        NUMERIC(5,1),
  fat_lb          NUMERIC(5,1),
  lean_lb         NUMERIC(5,1),
  bmc_lb          NUMERIC(4,2),
  visceral_fat    NUMERIC(4,2),
  bmd             NUMERIC(4,3),
  bone_density_t  NUMERIC(3,1),
  bone_density_z  NUMERIC(3,1),
  regions         JSONB,
  pdf             BYTEA,
  source          TEXT NOT NULL DEFAULT 'manual',
  batch_id        INTEGER REFERENCES import_batches(id) ON DELETE CASCADE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Workouts from a quick log, Oura or Apple Health. The same session from two sources is merged into one
-- row (shared/workouts.ts); source becomes e.g. 'manual+oura'. counts_toward_goal is false for walks.
CREATE TABLE IF NOT EXISTS workouts (
  id                  SERIAL PRIMARY KEY,
  date                DATE NOT NULL,
  type                TEXT NOT NULL CHECK (type IN ('strength','yoga','cardio','hike','walk','other')),
  minutes             INTEGER,
  kcal                INTEGER,
  start_at            TIMESTAMPTZ,
  label               TEXT,
  source              TEXT NOT NULL DEFAULT 'manual',
  external_id         TEXT,
  counts_toward_goal  BOOLEAN NOT NULL DEFAULT true,
  batch_id            INTEGER REFERENCES import_batches(id) ON DELETE CASCADE,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS workouts_date ON workouts(date);
CREATE UNIQUE INDEX IF NOT EXISTS workouts_external ON workouts(external_id) WHERE external_id IS NOT NULL;

-- Weekly movement goals: one row per kind (strength, yoga, cardio_hike).
CREATE TABLE IF NOT EXISTS activity_goals (
  type         TEXT PRIMARY KEY CHECK (type IN ('strength','yoga','cardio_hike')),
  per_week     INTEGER NOT NULL,
  up_to        INTEGER,
  min_minutes  INTEGER NOT NULL DEFAULT 0,
  active       BOOLEAN NOT NULL DEFAULT true
);

-- Oura's daily activity and sleep score, for the coach and the calorie target.
-- Overnight breathing rate and average heart rate (the Heart & breath chart on Insights).
ALTER TABLE wearable_days ADD COLUMN IF NOT EXISTS resp_rate NUMERIC(4,1);
ALTER TABLE wearable_days ADD COLUMN IF NOT EXISTS avg_hr NUMERIC(5,1);
ALTER TABLE wearable_days ADD COLUMN IF NOT EXISTS steps INTEGER;
ALTER TABLE wearable_days ADD COLUMN IF NOT EXISTS active_kcal INTEGER;
ALTER TABLE wearable_days ADD COLUMN IF NOT EXISTS active_min INTEGER;
ALTER TABLE wearable_days ADD COLUMN IF NOT EXISTS active_through_hour REAL;
ALTER TABLE wearable_days ADD COLUMN IF NOT EXISTS sleep_score INTEGER;
ALTER TABLE wearable_days ADD COLUMN IF NOT EXISTS active_target_kcal INTEGER;
-- Oura stress (minutes of high stress and of recovery, and the day's summary), resilience, and heart health.
ALTER TABLE wearable_days ADD COLUMN IF NOT EXISTS stress_high_min INTEGER;
ALTER TABLE wearable_days ADD COLUMN IF NOT EXISTS recovery_high_min INTEGER;
ALTER TABLE wearable_days ADD COLUMN IF NOT EXISTS stress_summary TEXT;
ALTER TABLE wearable_days ADD COLUMN IF NOT EXISTS resilience TEXT;
ALTER TABLE wearable_days ADD COLUMN IF NOT EXISTS vascular_age INTEGER;
ALTER TABLE wearable_days ADD COLUMN IF NOT EXISTS vo2_max NUMERIC(4,1);

-- Food (docs/PRD.md → M3). Your own library grows as you log; meals keep each item's numbers so a
-- day's totals are a sum. Photos are read and then dropped, never stored.
CREATE TABLE IF NOT EXISTS foods (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL,
  name_key    TEXT NOT NULL UNIQUE,
  serving     TEXT,
  kcal        INTEGER NOT NULL DEFAULT 0,
  protein_g   REAL NOT NULL DEFAULT 0,
  carbs_g     REAL NOT NULL DEFAULT 0,
  fat_g       REAL NOT NULL DEFAULT 0,
  fiber_g     REAL NOT NULL DEFAULT 0,
  micros      JSONB NOT NULL DEFAULT '{}',
  source      TEXT NOT NULL DEFAULT 'log',
  uses        INTEGER NOT NULL DEFAULT 0,
  last_used   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS meals (
  id          SERIAL PRIMARY KEY,
  date        DATE NOT NULL,
  slot        TEXT NOT NULL CHECK (slot IN ('breakfast','lunch','dinner','snack')),
  items       JSONB NOT NULL,
  kcal        INTEGER NOT NULL DEFAULT 0,
  protein_g   REAL NOT NULL DEFAULT 0,
  transcript  TEXT,
  confidence  REAL,
  source      TEXT NOT NULL DEFAULT 'manual',
  batch_id    INTEGER REFERENCES import_batches(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS meals_date ON meals(date);

CREATE TABLE IF NOT EXISTS combos (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL,
  slot        TEXT,
  items       JSONB NOT NULL,
  uses        INTEGER NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Daily targets (docs/PRD.md → M8), one row per day, kept as history so you can see how they moved.
-- inputs holds every part of the calculation; reason says why it last changed.
CREATE TABLE IF NOT EXISTS targets (
  date          DATE PRIMARY KEY,
  kcal          INTEGER NOT NULL,
  protein_g     INTEGER NOT NULL,
  carbs_g       INTEGER NOT NULL,
  fat_g         INTEGER NOT NULL,
  burn_estimate INTEGER NOT NULL,
  mode          TEXT NOT NULL,
  reason        TEXT,
  inputs        JSONB NOT NULL,
  changed_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Tags: alcohol, social, stress, magnesium, meditation... (shared/tags.ts). Meditation also arrives
-- from Oura and Apple Health; external_id keeps a synced session from being stored twice.
CREATE TABLE IF NOT EXISTS tags (
  id          SERIAL PRIMARY KEY,
  date        DATE NOT NULL,
  at          TIMESTAMPTZ,
  name        TEXT NOT NULL,
  amount      NUMERIC(7,1),
  source      TEXT NOT NULL DEFAULT 'manual',
  external_id TEXT UNIQUE,
  batch_id    INTEGER REFERENCES import_batches(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tags_date ON tags(date);

-- Care team (docs/PRD.md → M5). Shared with the partner login: both read and edit (CLAUDE.md rule 4).
CREATE TABLE IF NOT EXISTS care_contacts (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL,
  role        TEXT NOT NULL DEFAULT 'other',
  practice    TEXT,
  phone       TEXT,
  email       TEXT,
  portal_url  TEXT,
  notes       TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS settings (
  key    TEXT PRIMARY KEY,
  value  JSONB NOT NULL
);
`;
