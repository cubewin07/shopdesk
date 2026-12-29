-- Đơn hàng (2026-12-29, overview-money design §6): finding orders by buyer, product and SKU over every order.
-- order_search_text is ShopDesk's own function (src/core/orders/search-text.ts), registered by openDb.
ALTER TABLE orders ADD COLUMN buyer_name TEXT;
ALTER TABLE orders ADD COLUMN search_norm TEXT;
UPDATE orders SET search_norm = order_search_text(platform_order_id, buyer_id, NULL, items_json);
-- The chat of an order's buyer.
CREATE INDEX conversations_by_buyer ON conversations (shop_id, buyer_id);

-- Orders worth a look (issue #23). A row stays after its reason is over, so that it is told only once.
CREATE TABLE order_flags (
  shop_id           TEXT NOT NULL,
  platform_order_id TEXT NOT NULL,
  reason            TEXT NOT NULL,
  -- What a jump in cancelled or returned orders is about: the product's key, or empty for the whole shop.
  subject           TEXT NOT NULL DEFAULT '',
  -- The reason in Vietnamese with its figures, as of the last look.
  detail            TEXT NOT NULL,
  first_seen_at     TEXT NOT NULL,
  -- 1 while the reason still holds.
  active            INTEGER NOT NULL,
  dismissed_at      TEXT,
  PRIMARY KEY (shop_id, platform_order_id, reason),
  FOREIGN KEY (shop_id, platform_order_id) REFERENCES orders (shop_id, platform_order_id) ON DELETE CASCADE
);
CREATE INDEX order_flags_open ON order_flags (shop_id, platform_order_id) WHERE active = 1 AND dismissed_at IS NULL;
-- Shops whose orders were looked at before. The first look tells nobody: a new install must not send a flood.
CREATE TABLE order_flag_shops (
  shop_id  TEXT PRIMARY KEY REFERENCES shops(id) ON DELETE CASCADE,
  first_at TEXT NOT NULL
);
