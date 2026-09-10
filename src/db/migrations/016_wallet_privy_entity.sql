-- 016: Privy wallet identifiers on user_wallets.
--
-- 014 already added `provider` and `external_wallet_id`; for Privy wallets the
-- latter holds the Privy wallet id, so no separate privy_wallet_id column is
-- added — one fact, one column.
--
-- What is genuinely new is the pair Privy needs beyond its own wallet id:
--
--   external_id  the id *we* assign at creation, letting us address a wallet as
--                `ext_wal_{external_id}` without storing a mapping first. It is
--                write-once at Privy, so it is write-once here too.
--   entity_*     the KYC entity the wallet is assigned to. Entity assignment is
--                a hard prerequisite for Privy fiat deposits and payouts, so an
--                unassigned wallet cannot transact fiat at all.

ALTER TABLE user_wallets
  ADD COLUMN IF NOT EXISTS external_id  VARCHAR(64),
  ADD COLUMN IF NOT EXISTS entity_type  VARCHAR(32),
  ADD COLUMN IF NOT EXISTS entity_id    VARCHAR(255),
  ADD COLUMN IF NOT EXISTS entity_assigned_at TIMESTAMPTZ;

-- Privy's own constraint: URL-safe characters, at most 64 of them. Enforced
-- here so an unusable wallet reference cannot be persisted.
ALTER TABLE user_wallets
  DROP CONSTRAINT IF EXISTS chk_user_wallets_external_id;
ALTER TABLE user_wallets
  ADD CONSTRAINT chk_user_wallets_external_id
  CHECK (external_id IS NULL OR external_id ~ '^[A-Za-z0-9_-]{1,64}$');

ALTER TABLE user_wallets
  DROP CONSTRAINT IF EXISTS chk_user_wallets_entity_type;
ALTER TABLE user_wallets
  ADD CONSTRAINT chk_user_wallets_entity_type
  CHECK (entity_type IS NULL OR entity_type IN ('individual', 'business'));

-- An entity id without a type (or the reverse) would be an unusable half-state.
ALTER TABLE user_wallets
  DROP CONSTRAINT IF EXISTS chk_user_wallets_entity_pair;
ALTER TABLE user_wallets
  ADD CONSTRAINT chk_user_wallets_entity_pair
  CHECK ((entity_type IS NULL) = (entity_id IS NULL));

CREATE UNIQUE INDEX IF NOT EXISTS uq_user_wallets_external_id
  ON user_wallets (external_id)
  WHERE external_id IS NOT NULL;
