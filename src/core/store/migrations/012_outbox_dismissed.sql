-- A failed reply stays in its chat until the owner retries or dismisses it (decision 2026-12-21).
ALTER TABLE outbox ADD COLUMN dismissed_at TEXT;
