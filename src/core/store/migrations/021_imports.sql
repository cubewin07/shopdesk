-- Files in (2026-12-29, issue #20).
-- When the file itself was made: of two files about the same thing, the newer one is right.
ALTER TABLE imports ADD COLUMN file_at TEXT;

-- How the owner matched a file's columns, by kind and platform ('' for a file of no platform). No field: the column isn't used.
CREATE TABLE import_columns (
  kind     TEXT NOT NULL,
  platform TEXT NOT NULL DEFAULT '',
  header   TEXT NOT NULL,
  field    TEXT,
  PRIMARY KEY (kind, platform, header)
);

-- Stretches ShopDesk holds every order of, apart from the one in order_sync: a gap lies between them.
-- Once something fills the gap they join it.
CREATE TABLE order_spans (
  shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  from_at TEXT NOT NULL,
  to_at   TEXT NOT NULL,
  PRIMARY KEY (shop_id, from_at)
);
