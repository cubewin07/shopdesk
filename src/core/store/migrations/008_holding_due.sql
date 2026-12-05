-- Phase 6b: the holding message goes out only after a delay (spec §6.4).
ALTER TABLE escalations ADD COLUMN holding_due_at TEXT;
