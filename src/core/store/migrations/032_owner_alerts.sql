-- One list of what the owner is told (docs/superpowers/specs/2027-01-02-owner-alerts-design.md).
CREATE TABLE owner_alerts (
  -- Names the occurrence: this draft, this wait, this deadline.
  key          TEXT PRIMARY KEY,
  source       TEXT NOT NULL,
  problem_json TEXT NOT NULL,
  opened_at    TEXT NOT NULL,
  -- Null: not yet. Also set when it was never meant to be told.
  told_at      TEXT,
  -- Came in during the quiet hours: waits for the morning summary.
  held         INTEGER NOT NULL DEFAULT 0,
  -- Broke again soon after it was told: not told again before this.
  not_before   TEXT,
  -- Solved.
  closed_at    TEXT
);
CREATE INDEX owner_alerts_open ON owner_alerts (source) WHERE closed_at IS NULL;

-- Null for what failed before this: old failures aren't news.
ALTER TABLE outbox ADD COLUMN failed_at TEXT;
-- 0: found by a shop's first look or by a changed limit. Listed, but never told.
ALTER TABLE order_flags ADD COLUMN news INTEGER NOT NULL DEFAULT 0;

-- What the separate watchers had told. The list above remembers it for all of them.
DROP TABLE return_alerts;
DROP TABLE wait_warnings;
DROP TABLE product_warnings;
DELETE FROM settings WHERE key = 'orders.unusual.untold';
