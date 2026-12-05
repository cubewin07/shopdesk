-- The newest message the owner's draft or card was based on: an approval sent after the buyer
-- wrote again is stale (spec §6.4 step 3). Numbered after later phases so it applies on any DB.
ALTER TABLE escalations ADD COLUMN based_on_message_id TEXT;
