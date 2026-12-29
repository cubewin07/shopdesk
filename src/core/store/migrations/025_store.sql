-- foreign_keys: off
-- In-store sales (#37): a shop can be the owner's own store. SQLite can't change a CHECK, so the table is
-- rebuilt the way its manual says. The runner keeps foreign keys off meanwhile, or dropping the old table
-- would delete everything that belongs to a shop, and checks every reference before this counts as done.
CREATE TABLE shops_new (
  id               TEXT PRIMARY KEY,
  platform         TEXT NOT NULL CHECK (platform IN ('shopee','tiktok','lazada','fake','store')),
  display_name     TEXT NOT NULL,
  partition        TEXT NOT NULL UNIQUE,
  proxy_json       TEXT,
  mode             TEXT NOT NULL DEFAULT 'draft_only' CHECK (mode IN ('auto','draft_only','off')),
  status           TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','needs_login','degraded','paused')),
  platform_shop_id TEXT,
  color            TEXT NOT NULL,
  created_at       TEXT NOT NULL,
  deleted_at       TEXT,
  source           TEXT NOT NULL DEFAULT 'native' CHECK (source IN ('native', 'sapo')),
  sapo_page_id     TEXT,
  shopmanager_id   TEXT,
  dry_run          INTEGER NOT NULL DEFAULT 0,
  last_page        TEXT
);
-- Shops made at the same moment are listed in the order they were added.
INSERT INTO shops_new (rowid, id, platform, display_name, partition, proxy_json, mode, status, platform_shop_id, color, created_at, deleted_at, source, sapo_page_id, shopmanager_id, dry_run, last_page)
  SELECT rowid, id, platform, display_name, partition, proxy_json, mode, status, platform_shop_id, color, created_at, deleted_at, source, sapo_page_id, shopmanager_id, dry_run, last_page FROM shops;
DROP TABLE shops;
ALTER TABLE shops_new RENAME TO shops;
CREATE UNIQUE INDEX shops_name_per_platform ON shops(platform, display_name) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX shops_sapo_page ON shops (sapo_page_id) WHERE sapo_page_id IS NOT NULL;
CREATE UNIQUE INDEX shops_shopmanager ON shops (shopmanager_id) WHERE shopmanager_id IS NOT NULL;

-- What an order doesn't say about a sale over the counter.
CREATE TABLE store_sales (
  shop_id     TEXT NOT NULL,
  order_id    TEXT NOT NULL,
  discount    INTEGER NOT NULL DEFAULT 0 CHECK (discount >= 0),
  payment     TEXT NOT NULL CHECK (payment IN ('cash','transfer','card','other')),
  note        TEXT NOT NULL DEFAULT '',
  recorded_at TEXT NOT NULL,
  PRIMARY KEY (shop_id, order_id),
  FOREIGN KEY (shop_id, order_id) REFERENCES orders (shop_id, platform_order_id) ON DELETE CASCADE
);
