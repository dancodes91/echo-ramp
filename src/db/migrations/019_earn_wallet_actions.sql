-- 019: Yield positions, wallet action lifecycle, and the new webhook sources.

-- ─── Earn positions ──────────────────────────────────────────────────────────

CREATE TYPE earn_position_status AS ENUM ('active', 'closed');

-- One row per (account, provider, vault). Principal and balance are tracked
-- separately so accrued yield is a derivable fact rather than a guess: the
-- provider reports the balance, we know what went in.
--
-- APY is a snapshot with the time it was observed, because a rate shown without
-- an as-of time reads as a promise.
CREATE TABLE earn_positions (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  account_id        UUID NOT NULL REFERENCES accounts (id),
  user_id           UUID NOT NULL REFERENCES end_users (id),
  wallet_id         UUID REFERENCES user_wallets (id),
  provider          VARCHAR(32) NOT NULL,
  -- The lending protocol behind the vault: morpho, aave, veda.
  protocol          VARCHAR(32) NOT NULL,
  vault_ref         VARCHAR(255) NOT NULL,
  vault_name        VARCHAR(255),
  chain             VARCHAR(32) NOT NULL,
  asset             VARCHAR(16) NOT NULL,
  decimals          SMALLINT NOT NULL,
  -- Net of withdrawals: what the user actually put in, in base units.
  principal_amount  NUMERIC(78, 0) NOT NULL DEFAULT 0,
  -- What the provider currently reports the position is worth.
  balance_amount    NUMERIC(78, 0) NOT NULL DEFAULT 0,
  apy_bps           INTEGER,
  apy_observed_at   TIMESTAMPTZ,
  status            earn_position_status NOT NULL DEFAULT 'active',
  provider_snapshot JSONB NOT NULL DEFAULT '{}',
  last_synced_at    TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT uq_earn_positions_vault UNIQUE (account_id, provider, vault_ref),
  CONSTRAINT chk_earn_positions_principal CHECK (principal_amount >= 0),
  CONSTRAINT chk_earn_positions_balance CHECK (balance_amount >= 0),
  CONSTRAINT chk_earn_positions_decimals CHECK (decimals BETWEEN 0 AND 36),
  -- A negative APY is not something any of these vaults report; a wrong sign
  -- would show up in the UI as a loss the user does not have.
  CONSTRAINT chk_earn_positions_apy CHECK (apy_bps IS NULL OR apy_bps >= 0),
  CONSTRAINT chk_earn_positions_apy_observed
    CHECK ((apy_bps IS NULL) = (apy_observed_at IS NULL))
);

CREATE INDEX idx_earn_positions_account ON earn_positions (account_id, status);
CREATE INDEX idx_earn_positions_sync ON earn_positions (provider, last_synced_at)
  WHERE status = 'active';

-- ─── Wallet actions ──────────────────────────────────────────────────────────

-- Anything the wallet does that is not a rail order: transfers, swaps, fiat
-- payouts, earn deposits and withdrawals, incentive claims.
--
-- Kept apart from rail_orders because these have no fiat leg and no corridor,
-- and apart from chain_transactions because a provider action may span several
-- transactions or none we can see. Status reuses the canonical movement
-- machine, so "submitted" never silently means "done".
CREATE TABLE wallet_actions (
  id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  account_id          UUID NOT NULL REFERENCES accounts (id),
  user_id             UUID NOT NULL REFERENCES end_users (id),
  wallet_id           UUID REFERENCES user_wallets (id),
  provider            VARCHAR(32) NOT NULL,
  provider_action_id  VARCHAR(255),
  kind                VARCHAR(32) NOT NULL,
  chain               VARCHAR(32),
  asset               VARCHAR(16),
  amount              NUMERIC(78, 0),
  decimals            SMALLINT,
  -- Populated for swaps, where two assets are in play.
  target_asset        VARCHAR(16),
  target_chain        VARCHAR(32),
  target_amount       NUMERIC(78, 0),
  target_decimals     SMALLINT,
  status              movement_status NOT NULL DEFAULT 'created',
  provider_status     VARCHAR(64),
  tx_hash             VARCHAR(66),
  rail_order_id       UUID REFERENCES rail_orders (id),
  earn_position_id    UUID REFERENCES earn_positions (id),
  -- The key we sent the provider, so a lost response can be resolved by asking
  -- rather than by repeating a value-moving call (rule 17).
  idempotency_key     VARCHAR(255),
  failure_reason      TEXT,
  metadata            JSONB NOT NULL DEFAULT '{}',
  submitted_at        TIMESTAMPTZ,
  confirmed_at        TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT chk_wallet_actions_kind CHECK (kind IN (
    'transfer',
    'swap',
    'fiat_payout',
    'earn_deposit',
    'earn_withdraw',
    'incentive_claim'
  )),
  CONSTRAINT chk_wallet_actions_amount CHECK (amount IS NULL OR amount >= 0),
  CONSTRAINT chk_wallet_actions_decimals
    CHECK (decimals IS NULL OR decimals BETWEEN 0 AND 36),
  -- An amount without its exponent is not an amount.
  CONSTRAINT chk_wallet_actions_amount_pair CHECK ((amount IS NULL) = (decimals IS NULL)),
  CONSTRAINT chk_wallet_actions_target_pair
    CHECK ((target_amount IS NULL) = (target_decimals IS NULL)),
  CONSTRAINT chk_wallet_actions_failure_reason
    CHECK (status <> 'failed' OR failure_reason IS NOT NULL)
);

CREATE UNIQUE INDEX uq_wallet_actions_provider_action
  ON wallet_actions (provider, provider_action_id)
  WHERE provider_action_id IS NOT NULL;
CREATE UNIQUE INDEX uq_wallet_actions_idempotency
  ON wallet_actions (provider, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
CREATE INDEX idx_wallet_actions_account
  ON wallet_actions (account_id, created_at DESC);
CREATE INDEX idx_wallet_actions_open
  ON wallet_actions (provider, status)
  WHERE status IN ('created', 'pending', 'submitted');
CREATE INDEX idx_wallet_actions_earn_position
  ON wallet_actions (earn_position_id)
  WHERE earn_position_id IS NOT NULL;

-- ─── Webhook sources ─────────────────────────────────────────────────────────

-- `source` was always a free VARCHAR rather than an enum. Constraining it now
-- catches a typo in a new webhook route, which would otherwise silently create
-- a source nothing processes. NOT VALID so existing rows are never rejected by
-- a constraint added after they were written.
ALTER TABLE webhook_inbox
  DROP CONSTRAINT IF EXISTS chk_webhook_inbox_source;
ALTER TABLE webhook_inbox
  ADD CONSTRAINT chk_webhook_inbox_source
  CHECK (source IN (
    'sumsub',
    'lydiam',
    'bcb',
    'plaid',
    'privy',
    'honeycoin',
    'avenia',
    'onmeta'
  )) NOT VALID;

-- ─── Reporting views ─────────────────────────────────────────────────────────

-- Human-readable amounts for BI tools and support, derived from the base units
-- rather than stored alongside them: a second copy of an amount is a second
-- thing that can be wrong. Never read by application code, which uses the
-- base-unit columns and the Money type.
CREATE VIEW rail_orders_reporting AS
SELECT
  o.id,
  o.account_id,
  o.user_id,
  o.provider,
  o.direction,
  o.corridor,
  o.status,
  o.provider_status,
  o.fiat_currency,
  o.fiat_amount / power(10::numeric, o.fiat_decimals) AS fiat_amount_display,
  o.asset,
  o.chain,
  o.crypto_amount / power(10::numeric, o.crypto_decimals) AS crypto_amount_display,
  o.external_reference,
  o.provider_ref,
  o.failure_reason,
  o.created_at,
  o.confirmed_at
FROM rail_orders o;

CREATE VIEW earn_positions_reporting AS
SELECT
  p.id,
  p.account_id,
  p.provider,
  p.protocol,
  p.vault_ref,
  p.vault_name,
  p.chain,
  p.asset,
  p.status,
  p.principal_amount / power(10::numeric, p.decimals) AS principal_display,
  p.balance_amount / power(10::numeric, p.decimals) AS balance_display,
  (p.balance_amount - p.principal_amount) / power(10::numeric, p.decimals) AS yield_display,
  p.apy_bps,
  p.apy_observed_at,
  p.last_synced_at
FROM earn_positions p;
