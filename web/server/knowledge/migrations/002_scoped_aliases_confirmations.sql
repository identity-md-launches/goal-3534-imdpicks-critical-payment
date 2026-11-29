-- V8.1 schema v2.
-- 1. Provider aliases are scoped by sport and entity kind: ESPN reuses numeric team ids across leagues (NBA Atlanta
--    Hawks and NFL Atlanta Falcons are both team 1), so (source, key) alone merged different participants.
-- 2. Participants that were merged across sports are split again: every event link whose event's sport differs from
--    the linked participant's sport is moved to a participant of the event's own sport (its name is refreshed by the
--    next ingestion pass, which writes the provider's current display name).
-- 3. Observations keep the first fetch (history) and record the latest successful confirmation of the same payload.
-- 4. Model evaluations and promotion decisions are persisted with sample sizes and the evaluation cutoff.
ALTER TABLE participant_aliases RENAME TO participant_aliases_v1;
CREATE TABLE participant_aliases (
  source_id TEXT NOT NULL, sport TEXT NOT NULL, kind TEXT NOT NULL, source_key TEXT NOT NULL,
  participant_id TEXT NOT NULL REFERENCES participants(id),
  PRIMARY KEY (source_id, sport, kind, source_key)
);
INSERT OR IGNORE INTO participant_aliases (source_id, sport, kind, source_key, participant_id)
  SELECT a.source_id, p.sport, p.kind, a.source_key, a.participant_id FROM participant_aliases_v1 a JOIN participants p ON p.id = a.participant_id;
CREATE TEMP TABLE split AS
  SELECT DISTINCT ep.event_id, ep.participant_id AS old_id, e.sport AS sport, p.kind AS kind, a.source_id AS source_id, a.source_key AS source_key,
    e.sport || ':' || a.source_id || ':' || a.source_key AS new_id, p.name AS name, p.short_name AS short_name, p.first_seen AS first_seen, p.last_seen AS last_seen
  FROM event_participants ep JOIN events e ON e.id = ep.event_id JOIN participants p ON p.id = ep.participant_id
  JOIN participant_aliases_v1 a ON a.participant_id = p.id
  WHERE e.sport <> p.sport;
INSERT OR IGNORE INTO participants (id, sport, kind, name, short_name, first_seen, last_seen)
  SELECT new_id, sport, kind, name, short_name, first_seen, last_seen FROM split;
INSERT OR IGNORE INTO participant_aliases (source_id, sport, kind, source_key, participant_id)
  SELECT source_id, sport, kind, source_key, new_id FROM split;
UPDATE event_participants SET participant_id = (SELECT s.new_id FROM split s WHERE s.event_id = event_participants.event_id AND s.old_id = event_participants.participant_id LIMIT 1)
  WHERE EXISTS (SELECT 1 FROM split s WHERE s.event_id = event_participants.event_id AND s.old_id = event_participants.participant_id);
DROP TABLE split;
DROP TABLE participant_aliases_v1;

ALTER TABLE observations ADD COLUMN confirmed_at INTEGER;  -- latest fetch that returned the same payload (NULL = first fetch only)
UPDATE observations SET confirmed_at = fetched_at WHERE confirmed_at IS NULL;

-- Which delivered report and on-chain delivery each prediction came from (provenance of the immutable record).
ALTER TABLE predictions ADD COLUMN request_id TEXT;
ALTER TABLE predictions ADD COLUMN market_p REAL;     -- same-market no-vig probability at delivery, when priced (baseline)
ALTER TABLE predictions ADD COLUMN decimal_odds REAL; -- the observed price of this outcome, when priced
CREATE TABLE IF NOT EXISTS model_evaluations (
  id INTEGER PRIMARY KEY AUTOINCREMENT, version TEXT NOT NULL, evaluated_at INTEGER NOT NULL, cutoff INTEGER NOT NULL,
  n INTEGER NOT NULL, brier REAL, log_loss REAL, baseline_n INTEGER NOT NULL, baseline_brier REAL,
  prior_version TEXT, prior_brier REAL, decision TEXT NOT NULL  -- 'promoted' | 'kept' | 'insufficient-sample'
);
