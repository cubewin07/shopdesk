-- Phase 3: order/product queries and accent-insensitive product search.
ALTER TABLE products ADD COLUMN name_norm TEXT;
CREATE INDEX orders_by_buyer ON orders (shop_id, buyer_id);
CREATE INDEX orders_by_created ON orders (created_at);
CREATE INDEX products_by_name ON products (shop_id, name_norm);
