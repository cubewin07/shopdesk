-- Shops reached through the Sapo Chat OmniAI inbox (docs/sapo-layout.md). A Sapo page is keyed by its
-- Sapo page id, never its name: the same shop name can exist on two platforms.
ALTER TABLE shops ADD COLUMN source TEXT NOT NULL DEFAULT 'native' CHECK (source IN ('native', 'sapo'));
ALTER TABLE shops ADD COLUMN sapo_page_id TEXT;
CREATE UNIQUE INDEX shops_sapo_page ON shops (sapo_page_id) WHERE sapo_page_id IS NOT NULL;
