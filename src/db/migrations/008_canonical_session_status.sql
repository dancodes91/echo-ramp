-- 008: Canonical session status + sub_status (provider details out of top-level state)
-- Migrates provider-named states (compliance_handoff_*, named_account_pending, etc.)
-- into status phases with JSONB sub_status metadata.

ALTER TABLE sessions
  ADD COLUMN IF NOT EXISTS sub_status JSONB NOT NULL DEFAULT '{}'::jsonb;

-- Drop enum-typed default before converting the column; otherwise DROP TYPE fails
-- ("default value for column state … depends on type session_state").
ALTER TABLE sessions
  ALTER COLUMN state DROP DEFAULT;

-- Remap while state is still the old enum: cast to text, rewrite, recreate enum.
ALTER TABLE sessions
  ALTER COLUMN state TYPE TEXT USING state::text;

UPDATE sessions SET
  sub_status = CASE state
    WHEN 'compliance_handoff_pending' THEN '{"compliance_handoff":"pending"}'::jsonb
    WHEN 'compliance_handoff_ok' THEN '{"compliance_handoff":"ok"}'::jsonb
    WHEN 'named_account_pending' THEN '{"named_account":"pending"}'::jsonb
    WHEN 'bank_link_required' THEN '{"bank_link":"required"}'::jsonb
    WHEN 'wallet_required' THEN '{"wallet":"required"}'::jsonb
    WHEN 'order_pending' THEN '{"funding_leg":"fiat"}'::jsonb
    WHEN 'compliance_pending' THEN '{"funding_leg":"awaiting_clearance"}'::jsonb
    ELSE COALESCE(sub_status, '{}'::jsonb)
  END,
  state = CASE state
    WHEN 'kyc_required' THEN 'kyc_pending'
    WHEN 'kyc_ok' THEN 'kyc_approved'
    WHEN 'compliance_handoff_pending' THEN 'onboarding'
    WHEN 'compliance_handoff_ok' THEN 'onboarding'
    WHEN 'named_account_pending' THEN 'onboarding'
    WHEN 'bank_link_required' THEN 'onboarding'
    WHEN 'wallet_required' THEN 'onboarding'
    WHEN 'quote_requested' THEN 'quote_pending'
    WHEN 'quote_ready' THEN 'quote_received'
    WHEN 'order_pending' THEN 'funding_pending'
    WHEN 'compliance_pending' THEN 'funding_pending'
    WHEN 'order_filled' THEN 'settling'
    ELSE state
  END;

DROP TYPE IF EXISTS session_state;

CREATE TYPE session_state AS ENUM (
  'created',
  'kyc_pending',
  'kyc_approved',
  'onboarding',
  'ready_for_quote',
  'quote_pending',
  'quote_received',
  'funding_pending',
  'funded',
  'screening',
  'converting',
  'converted',
  'settling',
  'settled',
  'completed',
  'failed',
  'cancelled'
);

ALTER TABLE sessions
  ALTER COLUMN state TYPE session_state USING state::session_state;

ALTER TABLE sessions
  ALTER COLUMN state SET DEFAULT 'created'::session_state;

CREATE INDEX IF NOT EXISTS idx_sessions_sub_status ON sessions USING GIN (sub_status);
