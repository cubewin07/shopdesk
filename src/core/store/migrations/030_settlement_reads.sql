-- When ShopDesk last asked a platform what an order brought in, and what it heard. The amounts are in `settlements`.
CREATE TABLE settlement_reads (
  shop_id           TEXT NOT NULL REFERENCES shops (id) ON DELETE CASCADE,
  platform_order_id TEXT NOT NULL,
  -- `waiting`: not paid out yet. `unreadable`: an answer ShopDesk doesn't understand.
  answer            TEXT NOT NULL CHECK (answer IN ('paid','waiting','unreadable')),
  asked_at          TEXT NOT NULL,
  PRIMARY KEY (shop_id, platform_order_id)
);
