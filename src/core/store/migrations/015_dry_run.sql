-- Per-shop rollout stage (phase 7, decision 2026-12-21): a shop in dry run (Chạy thử) never reaches a
-- buyer; the outbox records its replies instead. Existing native shops on real platforms are web only
-- today, so starting them in Chạy thử changes nothing the owner sees.
ALTER TABLE shops ADD COLUMN dry_run INTEGER NOT NULL DEFAULT 0;
UPDATE shops SET dry_run = 1 WHERE platform <> 'fake' AND source = 'native' AND shopmanager_id IS NULL;
