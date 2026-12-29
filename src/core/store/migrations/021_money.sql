-- The shop's money (2026-12-29, docs/superpowers/specs/2026-12-29-overview-money-design.md §5).
-- Amounts are whole đồng. `on_day` and `applies_from` are days in Vietnam (YYYY-MM-DD); other times are ISO instants.
CREATE TABLE imports (
  id           TEXT PRIMARY KEY,
  kind         TEXT NOT NULL CHECK (kind IN ('orders','products','payouts','ads','costs','bank')),
  shop_id      TEXT REFERENCES shops(id) ON DELETE CASCADE,
  file_name    TEXT NOT NULL,
  rows_added   INTEGER NOT NULL,
  rows_known   INTEGER NOT NULL,
  rows_skipped INTEGER NOT NULL,
  covers_from  TEXT,
  covers_to    TEXT,
  created_at   TEXT NOT NULL
);
CREATE INDEX imports_created ON imports (created_at);

-- What one piece costs the shop, from a day on. With a SKU it holds for every shop that sells that SKU.
CREATE TABLE cost_prices (
  id           TEXT PRIMARY KEY,
  shop_id      TEXT REFERENCES shops(id) ON DELETE CASCADE,
  sku          TEXT,
  name         TEXT NOT NULL,
  variant      TEXT NOT NULL DEFAULT '',
  name_norm    TEXT NOT NULL,
  variant_norm TEXT NOT NULL DEFAULT '',
  cost         INTEGER NOT NULL CHECK (cost >= 0),
  applies_from TEXT NOT NULL,
  source       TEXT NOT NULL CHECK (source IN ('manual','file')),
  created_at   TEXT NOT NULL
);
CREATE UNIQUE INDEX cost_prices_once ON cost_prices (COALESCE(shop_id, ''), COALESCE(sku, ''), name_norm, variant_norm, applies_from);
CREATE INDEX cost_prices_by_sku ON cost_prices (sku) WHERE sku IS NOT NULL;

-- Costs that belong to no order. A row for a month is spread over its days. No shop and no platform: a shared cost.
CREATE TABLE costs (
  id          TEXT PRIMARY KEY,
  kind        TEXT NOT NULL CHECK (kind IN ('ads','rent','wages','packaging','shipping','other')),
  amount      INTEGER NOT NULL CHECK (amount >= 0),
  spread      TEXT NOT NULL CHECK (spread IN ('day','month')),
  on_day      TEXT NOT NULL,
  platform    TEXT,
  shop_id     TEXT REFERENCES shops(id) ON DELETE CASCADE,
  note        TEXT NOT NULL DEFAULT '',
  source      TEXT NOT NULL CHECK (source IN ('manual','file')),
  import_id   TEXT REFERENCES imports(id) ON DELETE SET NULL,
  natural_key TEXT UNIQUE,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE INDEX costs_by_day ON costs (on_day);

-- What a platform deducted and paid for one order in one payout. A refund later is another row.
-- Deductions are positive; NULL: the file doesn't say.
CREATE TABLE settlements (
  id                TEXT PRIMARY KEY,
  shop_id           TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  platform_order_id TEXT,
  payout_ref        TEXT,
  settled_at        TEXT NOT NULL,
  gross             INTEGER,
  refund            INTEGER,
  commission        INTEGER,
  payment_fee       INTEGER,
  shipping_fee      INTEGER,
  affiliate         INTEGER,
  return_cost       INTEGER,
  tax               INTEGER,
  other_fee         INTEGER,
  net               INTEGER NOT NULL,
  import_id         TEXT REFERENCES imports(id) ON DELETE SET NULL,
  natural_key       TEXT NOT NULL,
  created_at        TEXT NOT NULL,
  UNIQUE (shop_id, natural_key)
);
CREATE INDEX settlements_by_order ON settlements (shop_id, platform_order_id);
CREATE INDEX settlements_by_time ON settlements (settled_at);

CREATE TABLE bank_entries (
  id          TEXT PRIMARY KEY,
  booked_at   TEXT NOT NULL,
  -- Money in is positive, money out negative.
  amount      INTEGER NOT NULL,
  description TEXT NOT NULL,
  reference   TEXT,
  import_id   TEXT REFERENCES imports(id) ON DELETE SET NULL,
  natural_key TEXT NOT NULL UNIQUE,
  created_at  TEXT NOT NULL
);
CREATE INDEX bank_entries_by_time ON bank_entries (booked_at);

-- One transfer from a platform to the shop's bank account.
CREATE TABLE payouts (
  id            TEXT PRIMARY KEY,
  shop_id       TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  ref           TEXT NOT NULL,
  paid_at       TEXT NOT NULL,
  amount        INTEGER NOT NULL,
  bank_entry_id TEXT UNIQUE REFERENCES bank_entries(id) ON DELETE SET NULL,
  matched_by    TEXT CHECK (matched_by IN ('auto','manual')),
  import_id     TEXT REFERENCES imports(id) ON DELETE SET NULL,
  created_at    TEXT NOT NULL,
  UNIQUE (shop_id, ref)
);

-- 'file': the last read of this shop's orders was an imported file, so it isn't kept up to date by itself.
ALTER TABLE order_sync ADD COLUMN via TEXT NOT NULL DEFAULT 'sync' CHECK (via IN ('sync','file'));
