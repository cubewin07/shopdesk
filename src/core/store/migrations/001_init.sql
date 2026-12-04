-- ShopDesk initial schema (spec §6.3)

CREATE TABLE shops (
  id               TEXT PRIMARY KEY,
  platform         TEXT NOT NULL CHECK (platform IN ('shopee','tiktok','lazada','fake')),
  display_name     TEXT NOT NULL,
  partition        TEXT NOT NULL UNIQUE,
  proxy_json       TEXT,
  mode             TEXT NOT NULL DEFAULT 'draft_only' CHECK (mode IN ('auto','draft_only','off')),
  status           TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','needs_login','degraded','paused')),
  platform_shop_id TEXT,
  color            TEXT NOT NULL,
  created_at       TEXT NOT NULL,
  deleted_at       TEXT
);
CREATE UNIQUE INDEX shops_name_per_platform ON shops(platform, display_name) WHERE deleted_at IS NULL;

CREATE TABLE conversations (
  id                       TEXT PRIMARY KEY,
  shop_id                  TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  platform_conversation_id TEXT NOT NULL,
  buyer_id                 TEXT,
  buyer_name               TEXT,
  last_message_at          TEXT,
  last_message_from        TEXT CHECK (last_message_from IN ('buyer','seller_human','seller_ai','platform_bot','system')),
  unread_count             INTEGER NOT NULL DEFAULT 0,
  needs_reply              INTEGER NOT NULL DEFAULT 0,
  state                    TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open','waiting_owner','handled')),
  note                     TEXT,
  tags                     TEXT,
  UNIQUE (shop_id, platform_conversation_id)
);

CREATE TABLE messages (
  id                  TEXT PRIMARY KEY,
  shop_id             TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  conversation_id     TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  platform_message_id TEXT NOT NULL,
  sender              TEXT NOT NULL CHECK (sender IN ('buyer','seller_human','seller_ai','platform_bot','system')),
  kind                TEXT NOT NULL CHECK (kind IN ('text','image','video','sticker','product_card','order_card','other')),
  text                TEXT,
  payload_json        TEXT,
  sent_at             TEXT NOT NULL,
  origin              TEXT NOT NULL CHECK (origin IN ('observed','sent_by_app')),
  UNIQUE (shop_id, platform_message_id)
);
CREATE INDEX messages_by_conversation ON messages(conversation_id, sent_at);

CREATE TABLE orders (
  shop_id           TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  platform_order_id TEXT NOT NULL,
  buyer_id          TEXT,
  status            TEXT NOT NULL,
  platform_status   TEXT,
  total             REAL,
  currency          TEXT,
  items_json        TEXT,
  tracking_no       TEXT,
  created_at        TEXT,
  updated_at        TEXT,
  raw_json          TEXT,
  PRIMARY KEY (shop_id, platform_order_id)
);

CREATE TABLE products (
  shop_id             TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  platform_product_id TEXT NOT NULL,
  name                TEXT NOT NULL,
  variants_json       TEXT,
  updated_at          TEXT,
  PRIMARY KEY (shop_id, platform_product_id)
);

CREATE TABLE handbooks (
  scope      TEXT PRIMARY KEY,
  content_md TEXT NOT NULL DEFAULT '',
  version    INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);

CREATE TABLE escalations (
  id                  TEXT PRIMARY KEY,
  conversation_id     TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  category            TEXT NOT NULL,
  reason              TEXT NOT NULL,
  draft_text          TEXT,
  holding_sent        INTEGER NOT NULL DEFAULT 0,
  status              TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent_draft','sent_edited','instructed','ignored','expired')),
  owner_text          TEXT,
  telegram_message_id TEXT,
  created_at          TEXT NOT NULL,
  resolved_at         TEXT
);

CREATE TABLE outbox (
  id                TEXT PRIMARY KEY,
  conversation_id   TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  text              TEXT NOT NULL,
  origin            TEXT NOT NULL CHECK (origin IN ('ai_auto','ai_after_instruction','human_app','owner_telegram')),
  status            TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sending','sent','failed','blocked')),
  guard_result_json TEXT,
  attempts          INTEGER NOT NULL DEFAULT 0,
  created_at        TEXT NOT NULL,
  sent_at           TEXT
);

CREATE TABLE audit_log (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  ts              TEXT NOT NULL,
  actor           TEXT NOT NULL CHECK (actor IN ('claude','owner','operator','system')),
  action          TEXT NOT NULL,
  shop_id         TEXT,
  conversation_id TEXT,
  details_json    TEXT
);

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
