-- Phase 6: one row per autopilot run (spec §6.11): the eval set's raw material and the cost display.
CREATE TABLE autopilot_runs (
  id                 TEXT PRIMARY KEY,
  created_at         TEXT NOT NULL,
  shop_id            TEXT NOT NULL,
  conversation_id    TEXT NOT NULL,
  trigger            TEXT NOT NULL,
  model              TEXT NOT NULL,
  served_by          TEXT,
  handbook_version   TEXT,
  input_json         TEXT NOT NULL,
  decision_json      TEXT,
  outcome            TEXT NOT NULL,
  error              TEXT,
  input_tokens       INTEGER,
  output_tokens      INTEGER,
  cache_read_tokens  INTEGER,
  cache_write_tokens INTEGER,
  latency_ms         INTEGER NOT NULL
);
CREATE INDEX autopilot_runs_created ON autopilot_runs(created_at);
