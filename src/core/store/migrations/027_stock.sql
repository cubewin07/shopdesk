-- One stock for every shop (docs/superpowers/specs/2026-12-30-stock-and-trade-design.md §2).
-- Amounts are whole đồng, times are ISO instants.
CREATE TABLE goods (
  id          TEXT PRIMARY KEY,
  sku         TEXT NOT NULL,
  -- The SKU without capitals and outer spaces: what orders are matched by.
  sku_key     TEXT NOT NULL UNIQUE,
  barcode     TEXT,
  name        TEXT NOT NULL,
  unit        TEXT NOT NULL DEFAULT '',
  -- Warn at or below this many. Null: ShopDesk goes by how fast it sells.
  min_stock   INTEGER CHECK (min_stock >= 0),
  active      INTEGER NOT NULL DEFAULT 1,
  search_norm TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE INDEX goods_by_barcode ON goods (barcode) WHERE barcode IS NOT NULL;

-- What a combo is made of. Goods with parts have no stock lines of their own.
CREATE TABLE goods_parts (
  goods_id TEXT NOT NULL REFERENCES goods(id) ON DELETE CASCADE,
  part_id  TEXT NOT NULL REFERENCES goods(id),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (goods_id, part_id),
  CHECK (goods_id <> part_id)
);
CREATE INDEX goods_parts_by_part ON goods_parts (part_id);

CREATE TABLE price_lists (
  id       TEXT PRIMARY KEY,
  name     TEXT NOT NULL UNIQUE,
  position INTEGER NOT NULL
);
CREATE TABLE goods_prices (
  goods_id TEXT NOT NULL REFERENCES goods(id) ON DELETE CASCADE,
  list_id  TEXT NOT NULL REFERENCES price_lists(id) ON DELETE CASCADE,
  price    INTEGER NOT NULL CHECK (price >= 0),
  PRIMARY KEY (goods_id, list_id)
);

-- Which goods a shop's product and variant are.
CREATE TABLE listing_links (
  shop_id     TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  -- Product and variant, as `listingKey` writes them.
  listing_key TEXT NOT NULL,
  name        TEXT NOT NULL,
  variant     TEXT NOT NULL DEFAULT '',
  -- Null: the owner said that this isn't kept in stock.
  goods_id    TEXT REFERENCES goods(id) ON DELETE CASCADE,
  source      TEXT NOT NULL CHECK (source IN ('file','owner')),
  created_at  TEXT NOT NULL,
  PRIMARY KEY (shop_id, listing_key)
);
CREATE INDEX listing_links_by_goods ON listing_links (goods_id);

-- Every change of stock. Stock on hand is the sum; no line is ever changed or deleted.
CREATE TABLE stock_moves (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  goods_id   TEXT NOT NULL REFERENCES goods(id),
  quantity   INTEGER NOT NULL CHECK (quantity <> 0),
  kind       TEXT NOT NULL CHECK (kind IN ('opening','order','return','purchase','count','adjust')),
  -- The order, purchase or count behind it.
  shop_id    TEXT,
  ref        TEXT,
  note       TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX stock_moves_by_goods ON stock_moves (goods_id, id);
CREATE INDEX stock_moves_by_ref ON stock_moves (kind, shop_id, ref);

-- Orders from before the opening that still move stock: those that were open then, with every line known.
CREATE TABLE stock_open_orders (
  shop_id           TEXT NOT NULL,
  platform_order_id TEXT NOT NULL,
  PRIMARY KEY (shop_id, platform_order_id)
);

-- Orders the platform stopped listing, as the owner settled them: the goods left, or they stayed.
CREATE TABLE stock_decisions (
  shop_id           TEXT NOT NULL,
  platform_order_id TEXT NOT NULL,
  outcome           TEXT NOT NULL CHECK (outcome IN ('left','stayed')),
  created_at        TEXT NOT NULL,
  PRIMARY KEY (shop_id, platform_order_id)
);
