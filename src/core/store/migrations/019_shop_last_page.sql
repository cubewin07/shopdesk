-- The page a shop's workspace was on, so a restart opens it again (2026-12-29).
ALTER TABLE shops ADD COLUMN last_page TEXT;
