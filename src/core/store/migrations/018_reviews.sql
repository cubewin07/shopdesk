-- Đánh giá (2026-12-29). The source gives no review id, so a review is its shop, order and product.
CREATE TABLE reviews (
  shop_id             TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  platform_order_id   TEXT NOT NULL,
  platform_product_id TEXT NOT NULL,
  product_name        TEXT NOT NULL,
  rating              INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment             TEXT NOT NULL,
  replied             INTEGER NOT NULL,
  created_at          TEXT NOT NULL,
  PRIMARY KEY (shop_id, platform_order_id, platform_product_id)
);
CREATE INDEX reviews_created ON reviews (created_at);
-- From when a shop's reviews are complete, when they were last read, and when all of them were.
CREATE TABLE review_sync (
  shop_id       TEXT PRIMARY KEY REFERENCES shops(id) ON DELETE CASCADE,
  complete_from TEXT NOT NULL,
  synced_at     TEXT NOT NULL,
  full_at       TEXT NOT NULL
);
