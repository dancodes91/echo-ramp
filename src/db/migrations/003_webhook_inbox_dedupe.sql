-- Phase 2: idempotent inbound webhook processing

ALTER TABLE webhook_inbox
  ADD COLUMN IF NOT EXISTS external_event_id VARCHAR(255);

CREATE UNIQUE INDEX IF NOT EXISTS idx_webhook_inbox_dedupe
  ON webhook_inbox (source, external_event_id)
  WHERE external_event_id IS NOT NULL;
