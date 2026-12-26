-- Tổng quan (2026-12-22). From when ShopDesk holds every order of a shop: figures for earlier days would be too low.
CREATE TABLE order_sync (
  shop_id       TEXT PRIMARY KEY REFERENCES shops(id) ON DELETE CASCADE,
  complete_from TEXT NOT NULL,
  synced_at     TEXT NOT NULL
);
-- A platform's own counts for today, for shops whose order list ShopDesk can't read. Only the latest reading.
CREATE TABLE shop_today (
  shop_id    TEXT PRIMARY KEY REFERENCES shops(id) ON DELETE CASCADE,
  orders     INTEGER,
  visitors   INTEGER,
  unpaid     INTEGER,
  to_ship    INTEGER,
  shipping   INTEGER,
  updated_at TEXT NOT NULL
);
