-- Phase 2: what the processor needs to deliver and explain outbox items.
ALTER TABLE outbox ADD COLUMN based_on_message_id TEXT;
ALTER TABLE outbox ADD COLUMN platform_message_id TEXT;
ALTER TABLE outbox ADD COLUMN error TEXT;
CREATE INDEX outbox_status_created ON outbox (status, created_at);
