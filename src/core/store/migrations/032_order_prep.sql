-- Orders whose goods somebody has taken from the shelves (docs/superpowers/specs/2027-01-02-order-work-design.md).
-- ShopDesk's own mark: no platform is told.
CREATE TABLE order_prep (
  shop_id           TEXT NOT NULL REFERENCES shops (id) ON DELETE CASCADE,
  platform_order_id TEXT NOT NULL,
  prepared_at       TEXT NOT NULL,
  PRIMARY KEY (shop_id, platform_order_id)
);
