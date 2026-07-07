ALTER TABLE webhook_deliveries
  ADD COLUMN IF NOT EXISTS last_error TEXT,
  ADD COLUMN IF NOT EXISTS dlq_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_dlq
  ON webhook_deliveries (dlq_at)
  WHERE dlq_at IS NOT NULL;
