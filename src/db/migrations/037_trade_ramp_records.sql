-- A Rheza record of a USD amount intended for the N3XT ramp. It is not a Safe
-- transfer and it is not an N3XT payment. Escrow stays on the trade Safe.

CREATE TABLE trade_ramp_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trade_id UUID NOT NULL REFERENCES trades (id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  usd_cents NUMERIC(78, 0) NOT NULL,
  status TEXT NOT NULL,
  provider_reference TEXT,
  created_by_user_id UUID NOT NULL REFERENCES end_users (id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_trade_ramp_records_trade ON trade_ramp_records (trade_id, created_at);

COMMENT ON TABLE trade_ramp_records IS
  'USD amounts recorded for the N3XT ramp. status recorded means Rheza stored the amount and did not submit a payment. Withdrawal, embedded onboarding, and NDDID are not represented here.';
