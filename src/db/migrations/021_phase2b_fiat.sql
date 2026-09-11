-- 021: Phase 2b — inbound fiat deposits as wallet actions, and ledger
-- idempotency for those actions.
--
-- VBAN deposits are not rail orders: the amount is unknown until the bank
-- transfer arrives. They share the wallet_actions lifecycle with payouts.

ALTER TABLE wallet_actions
  DROP CONSTRAINT IF EXISTS chk_wallet_actions_kind;
ALTER TABLE wallet_actions
  ADD CONSTRAINT chk_wallet_actions_kind CHECK (kind IN (
    'transfer',
    'swap',
    'fiat_payout',
    'fiat_deposit',
    'earn_deposit',
    'earn_withdraw',
    'incentive_claim'
  ));

ALTER TABLE wallet_actions
  ADD COLUMN IF NOT EXISTS fiat_deposit_account_id UUID REFERENCES fiat_deposit_accounts (id),
  ADD COLUMN IF NOT EXISTS fiat_payout_account_id UUID REFERENCES fiat_payout_accounts (id);

CREATE INDEX IF NOT EXISTS idx_wallet_actions_fiat_deposit
  ON wallet_actions (fiat_deposit_account_id)
  WHERE fiat_deposit_account_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_wallet_actions_fiat_payout
  ON wallet_actions (fiat_payout_account_id)
  WHERE fiat_payout_account_id IS NOT NULL;

ALTER TABLE ledger_events
  ADD COLUMN IF NOT EXISTS wallet_action_id UUID REFERENCES wallet_actions (id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ledger_events_wallet_action
  ON ledger_events (wallet_action_id)
  WHERE wallet_action_id IS NOT NULL;

-- One standing VBAN per account, currency and destination chain.
CREATE UNIQUE INDEX IF NOT EXISTS uq_fiat_deposit_standing
  ON fiat_deposit_accounts (account_id, currency, destination_chain)
  WHERE reusable = TRUE AND status IN ('pending', 'active');
