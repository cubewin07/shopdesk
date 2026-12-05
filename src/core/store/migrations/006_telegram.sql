-- Phase 5: Telegram — paired chats, sent cards and reminder state.
ALTER TABLE escalations ADD COLUMN reminded_at TEXT;

CREATE TABLE telegram_chats (
  chat_id   TEXT PRIMARY KEY,
  name      TEXT NOT NULL,
  paired_at TEXT NOT NULL
);

CREATE TABLE telegram_cards (
  escalation_id TEXT NOT NULL,
  chat_id       TEXT NOT NULL,
  message_id    INTEGER NOT NULL,
  PRIMARY KEY (escalation_id, chat_id)
);
