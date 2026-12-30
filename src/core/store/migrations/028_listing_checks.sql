-- What a shop showed for a listing the last time the owner set it by hand, for shops whose product lists ShopDesk can't read.
CREATE TABLE listing_checks (
  shop_id TEXT NOT NULL REFERENCES shops (id) ON DELETE CASCADE,
  listing_key TEXT NOT NULL,
  -- 1: it could be bought.
  on_sale INTEGER NOT NULL,
  checked_at TEXT NOT NULL,
  PRIMARY KEY (shop_id, listing_key)
);
