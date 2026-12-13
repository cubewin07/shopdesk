-- Shops served by AutoShopee ShopManager's local MCP (docs/2026-12-13-chat-autopilot-discovery.md),
-- keyed by ShopManager's own shop UUID.
ALTER TABLE shops ADD COLUMN shopmanager_id TEXT;
CREATE UNIQUE INDEX shops_shopmanager ON shops (shopmanager_id) WHERE shopmanager_id IS NOT NULL;
