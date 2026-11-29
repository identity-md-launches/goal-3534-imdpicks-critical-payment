-- IMD PICKS knowledge engine, schema v1. SQLite (node:sqlite). Every observation keeps provenance and timestamps.
CREATE TABLE IF NOT EXISTS sources (
  id TEXT PRIMARY KEY,            -- 'espn-site', 'the-odds-api', ...
  name TEXT NOT NULL, url TEXT NOT NULL,
  permission TEXT NOT NULL,       -- 'licensed', 'public-terms-unverified', ...: recorded, never assumed
  needs_key INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS participants (
  id TEXT PRIMARY KEY,            -- stable id: <sport>:<source>:<source participant id>
  sport TEXT NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL, short_name TEXT,
  first_seen INTEGER NOT NULL, last_seen INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS participant_aliases (  -- cross-source identity: one stable id, many source ids
  source_id TEXT NOT NULL, source_key TEXT NOT NULL, participant_id TEXT NOT NULL REFERENCES participants(id),
  PRIMARY KEY (source_id, source_key)
);
CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,            -- <sport>:<source>:<source event id>
  sport TEXT NOT NULL, league TEXT NOT NULL, name TEXT NOT NULL,
  start_at INTEGER NOT NULL, status TEXT NOT NULL, venue TEXT,
  source_id TEXT NOT NULL REFERENCES sources(id), fetched_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS events_start ON events(start_at);
CREATE TABLE IF NOT EXISTS event_participants (
  event_id TEXT NOT NULL REFERENCES events(id), participant_id TEXT NOT NULL REFERENCES participants(id),
  side TEXT NOT NULL, record TEXT, PRIMARY KEY (event_id, participant_id)
);
-- Schedules, statistics, rankings, injuries, lineups, odds, results, news, performances: one table, typed by kind.
CREATE TABLE IF NOT EXISTS observations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('schedule','stats','ranking','injury','lineup','odds','result','news','performance')),
  event_id TEXT NOT NULL DEFAULT '', participant_id TEXT NOT NULL DEFAULT '',  -- '' not NULL: NULLs would defeat the UNIQUE dedupe
  source_id TEXT NOT NULL REFERENCES sources(id), source_url TEXT NOT NULL,
  observed_at INTEGER NOT NULL,   -- when the source says the fact was true (or fetched_at when it does not say)
  fetched_at INTEGER NOT NULL,    -- when we read it
  stale_after INTEGER NOT NULL,   -- freshness horizon for this kind
  payload TEXT NOT NULL, hash TEXT NOT NULL,
  UNIQUE (kind, event_id, participant_id, source_id, hash)   -- dedupe: the same fact from the same source is stored once
);
CREATE INDEX IF NOT EXISTS obs_event ON observations(event_id, kind, fetched_at);
CREATE TABLE IF NOT EXISTS conflicts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, event_id TEXT NOT NULL, field TEXT NOT NULL,
  a_source TEXT NOT NULL, a_value TEXT NOT NULL, b_source TEXT NOT NULL, b_value TEXT NOT NULL,
  detected_at INTEGER NOT NULL, resolved INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS ingest_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, source_id TEXT NOT NULL, target TEXT NOT NULL,
  started_at INTEGER NOT NULL, finished_at INTEGER, ok INTEGER, attempts INTEGER NOT NULL DEFAULT 0,
  inserted INTEGER NOT NULL DEFAULT 0, duplicates INTEGER NOT NULL DEFAULT 0, error TEXT
);
-- Immutable pre-event predictions and their settlement (continuous learning / track record).
CREATE TABLE IF NOT EXISTS predictions (
  id TEXT PRIMARY KEY, event_id TEXT NOT NULL, market TEXT NOT NULL, outcome TEXT NOT NULL,
  probability REAL NOT NULL, model_version TEXT NOT NULL, report_hash TEXT NOT NULL,
  recorded_at INTEGER NOT NULL, event_start INTEGER NOT NULL,
  CHECK (recorded_at < event_start)  -- only pre-event predictions can be stored
);
CREATE TRIGGER IF NOT EXISTS predictions_immutable_u BEFORE UPDATE ON predictions BEGIN SELECT RAISE(ABORT, 'predictions are immutable'); END;
CREATE TRIGGER IF NOT EXISTS predictions_immutable_d BEFORE DELETE ON predictions BEGIN SELECT RAISE(ABORT, 'predictions are immutable'); END;
CREATE TABLE IF NOT EXISTS settlements (
  prediction_id TEXT PRIMARY KEY REFERENCES predictions(id), result TEXT NOT NULL CHECK (result IN ('win','loss','void')),
  result_source TEXT NOT NULL, known_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS model_versions (
  version TEXT PRIMARY KEY, created_at INTEGER NOT NULL, parent TEXT, change TEXT NOT NULL,
  train_n INTEGER NOT NULL, holdout_n INTEGER NOT NULL, brier REAL, log_loss REAL, baseline_brier REAL, promoted INTEGER NOT NULL
);
