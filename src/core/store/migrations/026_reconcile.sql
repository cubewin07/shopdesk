-- Đối soát (2026-12-29): matches the owner undid. ShopDesk never makes the same match by itself again.
CREATE TABLE payout_match_refusals (
  payout_id     TEXT NOT NULL REFERENCES payouts(id) ON DELETE CASCADE,
  bank_entry_id TEXT NOT NULL REFERENCES bank_entries(id) ON DELETE CASCADE,
  created_at    TEXT NOT NULL,
  PRIMARY KEY (payout_id, bank_entry_id)
);
