-- Who the shop is talking to. Real inboxes also hold other shops' ads, platform vouchers and vendor
-- pitches; Claude never answers those and they never need a reply (decision 2026-12-21).
ALTER TABLE conversations ADD COLUMN counterpart TEXT NOT NULL DEFAULT 'buyer' CHECK (counterpart IN ('buyer','non_buyer'));
