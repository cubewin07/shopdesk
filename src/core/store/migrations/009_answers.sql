-- Phase 6b: every answer Claude got to a buyer, for the Lịch sử trả lời page (spec §6.8).
CREATE TABLE answers (
  id              TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  kind            TEXT NOT NULL CHECK (kind IN ('auto','approved','edited','instructed')),
  question_json   TEXT NOT NULL,
  text            TEXT NOT NULL,
  escalation_id   TEXT,
  outbox_ids_json TEXT NOT NULL,
  created_at      TEXT NOT NULL
);
CREATE INDEX answers_created ON answers (created_at);
