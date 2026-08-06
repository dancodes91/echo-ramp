-- 011: Harden idempotency — request fingerprint + outbound delivery keys

-- Request body/method/path fingerprint for conflict detection (same key, different request → 409)
ALTER TABLE idempotency_keys
  ADD COLUMN IF NOT EXISTS request_hash VARCHAR(64);

-- Allow pending claim rows (response_status = 0) before the handler finishes
COMMENT ON COLUMN idempotency_keys.request_hash IS
  'SHA-256 hex of method|path|stable JSON body; used to detect idempotency_key_reuse';

-- Outbound webhook idempotency key for integrator dedupe
ALTER TABLE webhook_deliveries
  ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(128);

UPDATE webhook_deliveries
SET idempotency_key = id::text
WHERE idempotency_key IS NULL;

ALTER TABLE webhook_deliveries
  ALTER COLUMN idempotency_key SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_webhook_delivery_idempotency
  ON webhook_deliveries (subscription_id, idempotency_key);

CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_idempotency_key
  ON webhook_deliveries (idempotency_key);
