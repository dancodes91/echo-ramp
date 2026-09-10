-- 018: On-chain truth, and the two kinds of fiat account.
--
-- chain_transactions is what makes a crypto leg believable. Every corridor
-- off-ramp asks the user to send an exact amount to a provider address, and a
-- submitted transaction is not a settled one (rule 9) — so confirmations are
-- tracked explicitly and a reorg is a representable outcome, not a surprise.

CREATE TYPE chain_transaction_status AS ENUM (
  'pending',
  'confirmed',
  -- Mined but the transfer reverted.
  'reverted',
  -- Dropped or replaced by a higher-fee transaction with the same nonce.
  'replaced',
  -- Never appeared and the window closed; requires human reconciliation.
  'abandoned'
);

CREATE TABLE chain_transactions (
  id                      UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  account_id              UUID NOT NULL REFERENCES accounts (id),
  -- CAIP-2, e.g. eip155:8453. Resolved via lib/chains.ts.
  chain                   VARCHAR(32) NOT NULL,
  tx_hash                 VARCHAR(66) NOT NULL,
  -- An ERC-20 Transfer is identified by (tx_hash, log_index): one transaction
  -- can carry several transfers, and only one of them may be ours.
  log_index               INTEGER,
  direction               VARCHAR(8) NOT NULL,
  from_address            VARCHAR(64) NOT NULL,
  to_address              VARCHAR(64) NOT NULL,
  token_address           VARCHAR(64) NOT NULL,
  asset                   VARCHAR(16) NOT NULL,
  amount                  NUMERIC(78, 0) NOT NULL,
  decimals                SMALLINT NOT NULL,
  block_number            BIGINT,
  confirmations           INTEGER NOT NULL DEFAULT 0,
  -- Snapshotted from the chain registry at creation, so raising the threshold
  -- later cannot retroactively unsettle a movement that already settled.
  required_confirmations  INTEGER NOT NULL,
  status                  chain_transaction_status NOT NULL DEFAULT 'pending',
  rail_order_id           UUID REFERENCES rail_orders (id),
  failure_reason          TEXT,
  first_seen_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  confirmed_at            TIMESTAMPTZ,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT chk_chain_transactions_direction CHECK (direction IN ('in', 'out')),
  CONSTRAINT chk_chain_transactions_amount CHECK (amount >= 0),
  CONSTRAINT chk_chain_transactions_decimals CHECK (decimals BETWEEN 0 AND 36),
  CONSTRAINT chk_chain_transactions_confirmations CHECK (confirmations >= 0),
  CONSTRAINT chk_chain_transactions_required CHECK (required_confirmations >= 1)
);

-- The monitor must be able to see the same transfer twice without double
-- crediting. COALESCE gives a stable key for rows we have not yet matched to a
-- log (a hash the user pasted before we saw the receipt).
CREATE UNIQUE INDEX uq_chain_transactions_transfer
  ON chain_transactions (chain, tx_hash, COALESCE(log_index, -1));
CREATE INDEX idx_chain_transactions_account
  ON chain_transactions (account_id, created_at DESC);
CREATE INDEX idx_chain_transactions_order
  ON chain_transactions (rail_order_id)
  WHERE rail_order_id IS NOT NULL;
-- What the confirmation poller sweeps.
CREATE INDEX idx_chain_transactions_pending
  ON chain_transactions (chain, status)
  WHERE status = 'pending';
CREATE INDEX idx_chain_transactions_to_address
  ON chain_transactions (chain, to_address);

-- ─── Fiat deposit accounts (money coming in) ─────────────────────────────────

CREATE TYPE fiat_account_status AS ENUM ('pending', 'active', 'failed', 'closed');

-- Persistent bank details the user pays *into* — Privy/Bridge virtual accounts.
-- No memo or reference is required, which is what makes them a real named
-- account rather than a one-time payment instruction.
--
-- Full bank coordinates are payment credentials, so they are held encrypted and
-- only a masked summary is stored in the clear for display (rule 18).
CREATE TABLE fiat_deposit_accounts (
  id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  account_id          UUID NOT NULL REFERENCES accounts (id),
  user_id             UUID NOT NULL REFERENCES end_users (id),
  wallet_id           UUID REFERENCES user_wallets (id),
  provider            VARCHAR(32) NOT NULL,
  provider_ref        VARCHAR(255) NOT NULL,
  currency            CHAR(3) NOT NULL,
  -- Which rail the payer uses: us_ach, us_wire, sepa, gbp_faster_payments,
  -- swift, pix, upi, mobile_money, local_bank.
  rail                VARCHAR(32) NOT NULL,
  -- Where the provider delivers the resulting crypto.
  destination_asset   VARCHAR(16) NOT NULL,
  destination_chain   VARCHAR(32) NOT NULL,
  -- Safe to render: bank name, holder name, last four digits.
  display_summary     JSONB NOT NULL DEFAULT '{}',
  -- AES-256-GCM (lib/field-encryption.ts) over the full coordinates.
  details_encrypted   TEXT,
  -- Temporary accounts exist: Honeycoin's bank on-ramp returns one that expires.
  -- The UI must not present those as a standing account.
  reusable            BOOLEAN NOT NULL DEFAULT TRUE,
  expires_at          TIMESTAMPTZ,
  status              fiat_account_status NOT NULL DEFAULT 'pending',
  failure_reason      TEXT,
  metadata            JSONB NOT NULL DEFAULT '{}',
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT uq_fiat_deposit_provider_ref UNIQUE (provider, provider_ref),
  -- A non-reusable account without an expiry would be indistinguishable from a
  -- standing one, which is exactly the confusion to avoid.
  CONSTRAINT chk_fiat_deposit_expiry
    CHECK (reusable OR expires_at IS NOT NULL)
);

CREATE INDEX idx_fiat_deposit_accounts_account
  ON fiat_deposit_accounts (account_id, status);
CREATE INDEX idx_fiat_deposit_accounts_currency
  ON fiat_deposit_accounts (account_id, currency, status);

-- ─── Fiat payout accounts (money going out) ──────────────────────────────────

-- External bank accounts, PIX keys, UPI IDs and mobile-money numbers the user
-- withdraws *to*. Separate table from deposit accounts because the trust model
-- is inverted: these are destinations chosen by the user and several providers
-- require them verified (OnMeta penny-drop) before any order may reference them.
CREATE TABLE fiat_payout_accounts (
  id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  account_id          UUID NOT NULL REFERENCES accounts (id),
  user_id             UUID NOT NULL REFERENCES end_users (id),
  provider            VARCHAR(32) NOT NULL,
  provider_ref        VARCHAR(255),
  rail                VARCHAR(32) NOT NULL,
  currency            CHAR(3) NOT NULL,
  country             CHAR(3),
  holder_name         VARCHAR(255),
  -- Safe to render, e.g. `····1234` or a partially masked UPI id.
  masked_identifier   VARCHAR(64) NOT NULL,
  details_encrypted   TEXT,
  verification_status verification_status NOT NULL DEFAULT 'not_started',
  status              fiat_account_status NOT NULL DEFAULT 'pending',
  failure_reason      TEXT,
  metadata            JSONB NOT NULL DEFAULT '{}',
  last_used_at        TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT chk_fiat_payout_verified_before_active
    CHECK (status <> 'active' OR verification_status = 'approved')
);

CREATE UNIQUE INDEX uq_fiat_payout_provider_ref
  ON fiat_payout_accounts (provider, provider_ref)
  WHERE provider_ref IS NOT NULL;
CREATE INDEX idx_fiat_payout_accounts_account
  ON fiat_payout_accounts (account_id, status);

-- Orders reference the fiat side they were created against, so a receipt can
-- always show where the money actually went.
ALTER TABLE rail_orders
  ADD COLUMN IF NOT EXISTS fiat_deposit_account_id UUID REFERENCES fiat_deposit_accounts (id),
  ADD COLUMN IF NOT EXISTS fiat_payout_account_id  UUID REFERENCES fiat_payout_accounts (id);

CREATE INDEX idx_rail_orders_deposit_account
  ON rail_orders (fiat_deposit_account_id)
  WHERE fiat_deposit_account_id IS NOT NULL;
CREATE INDEX idx_rail_orders_payout_account
  ON rail_orders (fiat_payout_account_id)
  WHERE fiat_payout_account_id IS NOT NULL;
