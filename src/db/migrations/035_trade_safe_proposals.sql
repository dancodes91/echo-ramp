-- 035: link a Safe and its proposals to a trade.
--
-- Standalone proposals stay valid: the new columns are nullable.
-- invalidated is still only Rheza's refusal to sign or execute. It does not
-- revoke stored signatures and it does not cancel anything on chain.
-- confirmed_funded_cents changes only after a confirmed transfer to the
-- deployed trade Safe. The application funding record stays in funded_cents.

ALTER TABLE safes
  ADD COLUMN trade_id UUID REFERENCES trades (id);

CREATE UNIQUE INDEX uq_safes_trade ON safes (trade_id) WHERE trade_id IS NOT NULL;

ALTER TABLE safe_proposals
  ADD COLUMN trade_id UUID REFERENCES trades (id),
  ADD COLUMN terms_version_id UUID REFERENCES trade_terms_versions (id),
  ADD COLUMN milestone_id UUID REFERENCES trade_milestones (id),
  ADD COLUMN settlement_applied_at TIMESTAMPTZ;

CREATE INDEX idx_safe_proposals_trade ON safe_proposals (trade_id, created_at);

ALTER TABLE trades
  ADD COLUMN confirmed_funded_cents NUMERIC(78, 0) NOT NULL DEFAULT 0,
  ADD COLUMN frozen_at TIMESTAMPTZ,
  ADD COLUMN freeze_lift_importer_at TIMESTAMPTZ,
  ADD COLUMN freeze_lift_exporter_at TIMESTAMPTZ,
  ADD COLUMN arbitrator_user_id UUID REFERENCES end_users (id);

ALTER TABLE trades
  ADD CONSTRAINT trades_confirmed_funded_nonnegative CHECK (confirmed_funded_cents >= 0);

CREATE TABLE trade_arbitrator_authorizations (
  trade_id    UUID NOT NULL REFERENCES trades (id),
  account_id  UUID NOT NULL REFERENCES accounts (id),
  user_id     UUID NOT NULL REFERENCES end_users (id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (trade_id, account_id)
);
