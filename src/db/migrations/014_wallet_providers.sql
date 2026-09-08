-- Account wallets may be Palisade/XRPL (legacy) or Privy/EVM (production).
-- Existing rows stay nullable so widget XRPL registrations remain valid.

ALTER TABLE user_wallets
  ADD COLUMN IF NOT EXISTS provider VARCHAR(32),
  ADD COLUMN IF NOT EXISTS external_wallet_id VARCHAR(255);

CREATE INDEX IF NOT EXISTS idx_user_wallets_provider
  ON user_wallets (provider)
  WHERE provider IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_user_wallets_external
  ON user_wallets (external_wallet_id)
  WHERE external_wallet_id IS NOT NULL;
