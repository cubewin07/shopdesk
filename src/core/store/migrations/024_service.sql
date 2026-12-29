-- Chăm sóc khách (2026-12-29, docs/superpowers/specs/2026-12-29-overview-money-design.md §4, §6).
-- From when ShopDesk holds a shop's chats, and when it last read the list. A shop without a row was never read.
CREATE TABLE chat_sync (
  shop_id       TEXT PRIMARY KEY REFERENCES shops(id) ON DELETE CASCADE,
  complete_from TEXT NOT NULL,
  synced_at     TEXT NOT NULL
);
-- When the owner was last told that this buyer waits too long: once per wait.
CREATE TABLE wait_warnings (
  conversation_id TEXT PRIMARY KEY REFERENCES conversations(id) ON DELETE CASCADE,
  warned_at       TEXT NOT NULL
);
-- Products the owner was warned about. `active`: still badly rated since then, so not told again.
CREATE TABLE product_warnings (
  product_key TEXT PRIMARY KEY,
  active      INTEGER NOT NULL,
  warned_at   TEXT NOT NULL
);
-- When a chat was marked "no reply needed": the reply figures leave that wait out.
CREATE INDEX audit_handled ON audit_log (conversation_id, ts) WHERE action IN ('conversation.handled', 'escalation.ignored');
CREATE INDEX escalations_by_conversation ON escalations (conversation_id);
CREATE INDEX answers_by_conversation ON answers (conversation_id);
