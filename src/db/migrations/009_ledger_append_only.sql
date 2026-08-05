-- 009: Append-only ledger enforcement + reconciliation fields
-- ledger_events must never be updated or deleted by application code.

ALTER TABLE ledger_events
  ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES end_users (id),
  ADD COLUMN IF NOT EXISTS integrator_id UUID REFERENCES integrator_accounts (id),
  ADD COLUMN IF NOT EXISTS order_id UUID REFERENCES orders (id),
  ADD COLUMN IF NOT EXISTS transfer_id UUID REFERENCES transfers (id),
  ADD COLUMN IF NOT EXISTS direction VARCHAR(10),
  ADD COLUMN IF NOT EXISTS tx_hash VARCHAR(255),
  ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'completed';

ALTER TABLE ledger_events
  DROP CONSTRAINT IF EXISTS ledger_events_direction_check;

ALTER TABLE ledger_events
  ADD CONSTRAINT ledger_events_direction_check
  CHECK (direction IS NULL OR direction IN ('in', 'out', 'neutral'));

ALTER TABLE ledger_events
  DROP CONSTRAINT IF EXISTS ledger_events_status_check;

ALTER TABLE ledger_events
  ADD CONSTRAINT ledger_events_status_check
  CHECK (status IN ('completed', 'failed', 'pending'));

-- Backfill attribution from sessions where possible.
UPDATE ledger_events le
SET
  user_id = COALESCE(le.user_id, s.user_id),
  integrator_id = COALESCE(le.integrator_id, s.integrator_id)
FROM sessions s
WHERE le.session_id = s.id
  AND (le.user_id IS NULL OR le.integrator_id IS NULL);

-- Derive direction for existing rows from event_type when unset.
UPDATE ledger_events
SET direction = CASE event_type::text
  WHEN 'fiat_deposit' THEN 'in'
  WHEN 'crypto_deposit' THEN 'in'
  WHEN 'on_ramp' THEN 'in'
  WHEN 'fiat_withdrawal' THEN 'out'
  WHEN 'crypto_withdrawal' THEN 'out'
  WHEN 'off_ramp' THEN 'out'
  WHEN 'internal_transfer' THEN 'neutral'
  WHEN 'fee' THEN 'neutral'
  WHEN 'state_change' THEN 'neutral'
  ELSE direction
END
WHERE direction IS NULL;

CREATE INDEX IF NOT EXISTS idx_ledger_user ON ledger_events (user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_ledger_integrator ON ledger_events (integrator_id, created_at);
CREATE INDEX IF NOT EXISTS idx_ledger_order ON ledger_events (order_id) WHERE order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ledger_transfer ON ledger_events (transfer_id) WHERE transfer_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ledger_tx_hash ON ledger_events (tx_hash) WHERE tx_hash IS NOT NULL;

CREATE OR REPLACE FUNCTION prevent_ledger_events_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'ledger_events is append-only: % not allowed', TG_OP
    USING ERRCODE = 'integrity_constraint_violation';
END;
$$;

DROP TRIGGER IF EXISTS trg_ledger_events_no_update ON ledger_events;
CREATE TRIGGER trg_ledger_events_no_update
  BEFORE UPDATE ON ledger_events
  FOR EACH ROW
  EXECUTE FUNCTION prevent_ledger_events_mutation();

DROP TRIGGER IF EXISTS trg_ledger_events_no_delete ON ledger_events;
CREATE TRIGGER trg_ledger_events_no_delete
  BEFORE DELETE ON ledger_events
  FOR EACH ROW
  EXECUTE FUNCTION prevent_ledger_events_mutation();

-- Soften grants for non-owner roles (owner retains rights; triggers enforce immutability).
REVOKE UPDATE, DELETE ON ledger_events FROM PUBLIC;
