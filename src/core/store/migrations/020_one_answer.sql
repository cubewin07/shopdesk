-- One answer per question (docs/superpowers/specs/2026-12-29-iphone-web-app-design.md §3): Claude's replies a
-- person beat are 'superseded', drafts a person answered directly are 'answered'. SQLite can't change a CHECK,
-- so both tables are rebuilt. rowid is copied because the queue order depends on it.
CREATE TABLE outbox_new (
  id                  TEXT PRIMARY KEY,
  conversation_id     TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  text                TEXT NOT NULL,
  origin              TEXT NOT NULL CHECK (origin IN ('ai_auto','ai_after_instruction','human_app','owner_telegram','owner_phone')),
  status              TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sending','sent','failed','blocked','superseded')),
  guard_result_json   TEXT,
  attempts            INTEGER NOT NULL DEFAULT 0,
  created_at          TEXT NOT NULL,
  sent_at             TEXT,
  based_on_message_id TEXT,
  platform_message_id TEXT,
  error               TEXT,
  dismissed_at        TEXT
);
INSERT INTO outbox_new (rowid, id, conversation_id, text, origin, status, guard_result_json, attempts, created_at, sent_at, based_on_message_id, platform_message_id, error, dismissed_at)
  SELECT rowid, id, conversation_id, text, origin, status, guard_result_json, attempts, created_at, sent_at, based_on_message_id, platform_message_id, error, dismissed_at FROM outbox;
DROP TABLE outbox;
ALTER TABLE outbox_new RENAME TO outbox;
CREATE INDEX outbox_status_created ON outbox (status, created_at);
CREATE INDEX outbox_by_conversation ON outbox (conversation_id, created_at);

CREATE TABLE escalations_new (
  id                  TEXT PRIMARY KEY,
  conversation_id     TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  category            TEXT NOT NULL,
  reason              TEXT NOT NULL,
  draft_text          TEXT,
  holding_sent        INTEGER NOT NULL DEFAULT 0,
  status              TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent_draft','sent_edited','instructed','ignored','expired','answered')),
  owner_text          TEXT,
  telegram_message_id TEXT,
  created_at          TEXT NOT NULL,
  resolved_at         TEXT,
  instruction_used_at TEXT,
  reminded_at         TEXT,
  holding_due_at      TEXT,
  based_on_message_id TEXT
);
INSERT INTO escalations_new (rowid, id, conversation_id, category, reason, draft_text, holding_sent, status, owner_text, telegram_message_id, created_at, resolved_at, instruction_used_at, reminded_at, holding_due_at, based_on_message_id)
  SELECT rowid, id, conversation_id, category, reason, draft_text, holding_sent, status, owner_text, telegram_message_id, created_at, resolved_at, instruction_used_at, reminded_at, holding_due_at, based_on_message_id FROM escalations;
DROP TABLE escalations;
ALTER TABLE escalations_new RENAME TO escalations;
CREATE INDEX escalations_by_status ON escalations (status, created_at);
