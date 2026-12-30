-- Following an order to the money (docs/superpowers/specs/2026-12-30-order-tracking-design.md). Amounts are whole đồng.

-- Returns and failed deliveries, as the platform last told them. What it says is not proof of anything.
CREATE TABLE returns (
  shop_id           TEXT NOT NULL REFERENCES shops (id) ON DELETE CASCADE,
  return_key        TEXT NOT NULL,
  platform_order_id TEXT NOT NULL,
  kind              TEXT NOT NULL CHECK (kind IN ('return','failed_delivery')),
  code              TEXT NOT NULL,
  stage             TEXT NOT NULL,
  -- The platform's own name of the stage, also for one that ShopDesk doesn't know.
  stage_raw         TEXT NOT NULL,
  hint              TEXT NOT NULL,
  reason            TEXT NOT NULL,
  solution          TEXT NOT NULL,
  -- Null: not said.
  refund            INTEGER,
  compensation      INTEGER,
  delivered         INTEGER NOT NULL,
  goods_moving      INTEGER NOT NULL,
  goods_back_at     TEXT,
  reply_by          TEXT,
  items_json        TEXT NOT NULL,
  first_seen_at     TEXT NOT NULL,
  changed_at        TEXT NOT NULL,
  PRIMARY KEY (shop_id, return_key)
);
CREATE INDEX returns_by_order ON returns (shop_id, platform_order_id);

-- Every change that was seen, the first sight included. Never changed or deleted.
CREATE TABLE return_changes (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  shop_id       TEXT NOT NULL REFERENCES shops (id) ON DELETE CASCADE,
  return_key    TEXT NOT NULL,
  stage         TEXT NOT NULL,
  stage_raw     TEXT NOT NULL,
  refund        INTEGER,
  compensation  INTEGER,
  goods_back_at TEXT,
  reply_by      TEXT,
  seen_at       TEXT NOT NULL
);
CREATE INDEX return_changes_by_return ON return_changes (shop_id, return_key, id);

CREATE TABLE return_reads (
  shop_id  TEXT PRIMARY KEY REFERENCES shops (id) ON DELETE CASCADE,
  -- When following began: goods that came back before it aren't asked about.
  began_at TEXT NOT NULL,
  read_at  TEXT NOT NULL,
  full_at  TEXT
);

-- The platform's own lines behind a settlement, signed as it writes them: negative was taken from the shop.
CREATE TABLE settlement_charges (
  shop_id        TEXT NOT NULL REFERENCES shops (id) ON DELETE CASCADE,
  settlement_key TEXT NOT NULL,
  position       INTEGER NOT NULL,
  part           TEXT NOT NULL,
  name           TEXT NOT NULL,
  label          TEXT NOT NULL,
  amount         INTEGER NOT NULL,
  PRIMARY KEY (shop_id, settlement_key, position)
);

-- What somebody at the shop said about a parcel that should come back. Its stock, if any, is in stock_returns.
CREATE TABLE order_receipts (
  shop_id           TEXT NOT NULL REFERENCES shops (id) ON DELETE CASCADE,
  platform_order_id TEXT NOT NULL,
  outcome           TEXT NOT NULL CHECK (outcome IN ('good','damaged','missing')),
  note              TEXT NOT NULL,
  created_at        TEXT NOT NULL,
  PRIMARY KEY (shop_id, platform_order_id)
);

-- Problems the owner took up with the platform, or accepted as lost.
CREATE TABLE order_cases (
  shop_id           TEXT NOT NULL REFERENCES shops (id) ON DELETE CASCADE,
  platform_order_id TEXT NOT NULL,
  state             TEXT NOT NULL CHECK (state IN ('claimed','accepted')),
  -- The problems it is about, with their amounts then: another one opens the order again.
  problems_json     TEXT NOT NULL,
  -- What the platform had paid for the order when it was claimed.
  net_then          INTEGER,
  note              TEXT NOT NULL,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL,
  PRIMARY KEY (shop_id, platform_order_id)
);

-- Deadlines the owner was told about, so that a restart doesn't tell them again.
CREATE TABLE return_alerts (
  shop_id    TEXT NOT NULL REFERENCES shops (id) ON DELETE CASCADE,
  return_key TEXT NOT NULL,
  reply_by   TEXT NOT NULL,
  hours      INTEGER NOT NULL,
  told_at    TEXT NOT NULL,
  PRIMARY KEY (shop_id, return_key, reply_by, hours)
);
