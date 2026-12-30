-- Suppliers, customers, purchases, counts, returns and the cash book (docs/superpowers/specs/2026-12-30-stock-and-trade-design.md).
-- Amounts are whole đồng.
CREATE TABLE parties (
  id            TEXT PRIMARY KEY,
  kind          TEXT NOT NULL CHECK (kind IN ('supplier','customer')),
  code          TEXT NOT NULL,
  name          TEXT NOT NULL,
  phone         TEXT NOT NULL DEFAULT '',
  address       TEXT NOT NULL DEFAULT '',
  note          TEXT NOT NULL DEFAULT '',
  price_list_id TEXT REFERENCES price_lists(id) ON DELETE SET NULL,
  active        INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  UNIQUE (kind, code)
);

-- What is owed: by the shop to a supplier, by a customer to the shop. Positive adds to the debt, negative pays it off.
-- The debt is the sum; no line is ever changed or deleted.
CREATE TABLE party_entries (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  party_id   TEXT NOT NULL REFERENCES parties(id),
  amount     INTEGER NOT NULL CHECK (amount <> 0),
  kind       TEXT NOT NULL CHECK (kind IN ('opening','purchase','return','sale','payment','adjust')),
  ref        TEXT,
  note       TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX party_entries_by_party ON party_entries (party_id, id);
CREATE INDEX party_entries_by_ref ON party_entries (kind, ref);

CREATE TABLE purchases (
  id          TEXT PRIMARY KEY,
  supplier_id TEXT NOT NULL REFERENCES parties(id),
  status      TEXT NOT NULL CHECK (status IN ('draft','received','cancelled')),
  discount    INTEGER NOT NULL DEFAULT 0 CHECK (discount >= 0),
  -- Freight and the like, paid to others: part of what the goods cost, not of what the supplier is owed.
  extra_cost  INTEGER NOT NULL DEFAULT 0 CHECK (extra_cost >= 0),
  note        TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL,
  received_at TEXT
);
CREATE TABLE purchase_lines (
  purchase_id TEXT NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
  goods_id    TEXT NOT NULL REFERENCES goods(id),
  position    INTEGER NOT NULL,
  quantity    INTEGER NOT NULL CHECK (quantity > 0),
  price       INTEGER NOT NULL CHECK (price >= 0),
  returned    INTEGER NOT NULL DEFAULT 0 CHECK (returned BETWEEN 0 AND quantity),
  -- The cost price this purchase led to, and the one already set for that day, if any: to undo it.
  cost_after  INTEGER,
  cost_before INTEGER,
  PRIMARY KEY (purchase_id, goods_id)
);
CREATE INDEX purchase_lines_by_goods ON purchase_lines (goods_id);

CREATE TABLE stock_counts (
  id         TEXT PRIMARY KEY,
  note       TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  done_at    TEXT
);
CREATE TABLE stock_count_lines (
  count_id TEXT NOT NULL REFERENCES stock_counts(id) ON DELETE CASCADE,
  goods_id TEXT NOT NULL REFERENCES goods(id),
  position INTEGER NOT NULL,
  counted  INTEGER NOT NULL CHECK (counted >= 0),
  -- On hand when it was counted: goods that leave before the count is finished aren't missing.
  expected INTEGER NOT NULL,
  PRIMARY KEY (count_id, goods_id)
);

-- What came back of an order that was cancelled or returned after it left. Only sellable pieces are stock again.
CREATE TABLE stock_returns (
  shop_id           TEXT NOT NULL,
  platform_order_id TEXT NOT NULL,
  goods_id          TEXT NOT NULL REFERENCES goods(id),
  sellable          INTEGER NOT NULL DEFAULT 0 CHECK (sellable >= 0),
  damaged           INTEGER NOT NULL DEFAULT 0 CHECK (damaged >= 0),
  missing           INTEGER NOT NULL DEFAULT 0 CHECK (missing >= 0),
  note              TEXT NOT NULL DEFAULT '',
  created_at        TEXT NOT NULL,
  PRIMARY KEY (shop_id, platform_order_id, goods_id)
);

-- Money in (positive) and out (negative). What an account holds is the sum, plus the platforms' payouts, which aren't copied here.
CREATE TABLE cash_entries (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  account    TEXT NOT NULL CHECK (account IN ('cash','bank')),
  amount     INTEGER NOT NULL CHECK (amount <> 0),
  kind       TEXT NOT NULL CHECK (kind IN ('opening','sale','customer','supplier','other','move','count')),
  party_id   TEXT REFERENCES parties(id),
  ref        TEXT,
  note       TEXT NOT NULL DEFAULT '',
  at         TEXT NOT NULL,
  -- The line this one takes back.
  undoes     INTEGER UNIQUE REFERENCES cash_entries(id),
  created_at TEXT NOT NULL
);
-- When an account was counted, also when the count agreed: a payout file imported later adds nothing the count had seen.
CREATE TABLE cash_counts (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  account    TEXT NOT NULL CHECK (account IN ('cash','bank')),
  counted_at TEXT NOT NULL
);
CREATE INDEX cash_entries_by_time ON cash_entries (at);
CREATE INDEX cash_entries_by_ref ON cash_entries (kind, ref);

ALTER TABLE store_sales ADD COLUMN customer_id TEXT REFERENCES parties(id);
ALTER TABLE store_sales ADD COLUMN vat INTEGER NOT NULL DEFAULT 0 CHECK (vat >= 0);
-- Paid when the sale was made. NULL: all of it.
ALTER TABLE store_sales ADD COLUMN paid INTEGER CHECK (paid >= 0);
