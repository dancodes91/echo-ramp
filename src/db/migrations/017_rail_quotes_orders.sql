-- 017: The provider-neutral money-movement model.
--
-- Replaces the XRPL/Lydiam-shaped `quotes` and `orders` for every new rail.
-- Those legacy tables are left untouched behind the XRPL feature flag; nothing
-- here reads or writes them.
--
-- Amount representation, deliberately uniform (rule 8):
--
--   *_amount    NUMERIC(78,0)  integer base units — wei, satoshi-equivalents,
--                              fiat minor units. Never a float, never rounded.
--   *_decimals  SMALLINT       the exponent that gives the human value.
--
-- 78 digits holds any uint256, so an 18-decimal token at any realistic supply
-- fits. The existing DECIMAL(30,8) columns cannot represent 18-decimal tokens
-- at all, which is why nothing here reuses them. Human-readable amounts are
-- derived, not stored: see the reporting view in 019.
--
-- Exchange rates are stored as an exact rational rather than a rounded decimal,
-- so a quote reproduces byte-for-byte and a fee can always be re-derived.

-- ─── Canonical movement enums ────────────────────────────────────────────────

CREATE TYPE movement_direction AS ENUM (
  'fiat_to_crypto',
  'crypto_to_fiat',
  'crypto_to_crypto'
);

-- Mirrors MovementStatus in types/index.ts and the transition table in
-- domain/movement-state.ts. No provider status is ever stored here.
CREATE TYPE movement_status AS ENUM (
  'created',
  'pending',
  'submitted',
  'partially_confirmed',
  'confirmed',
  'failed',
  'cancelled',
  'expired'
);

CREATE TYPE rail_quote_status AS ENUM (
  'active',
  'accepted',
  'expired',
  'superseded'
);

-- ─── Rail quotes ─────────────────────────────────────────────────────────────

CREATE TABLE rail_quotes (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  account_id        UUID NOT NULL REFERENCES accounts (id),
  user_id           UUID NOT NULL REFERENCES end_users (id),
  provider          VARCHAR(32) NOT NULL,
  direction         movement_direction NOT NULL,
  -- ISO 3166-1 alpha-2 country, or a region code for multi-country corridors.
  corridor          VARCHAR(8) NOT NULL,

  fiat_currency     CHAR(3) NOT NULL,
  fiat_amount       NUMERIC(78, 0) NOT NULL,
  fiat_decimals     SMALLINT NOT NULL,

  asset             VARCHAR(16) NOT NULL,
  chain             VARCHAR(32) NOT NULL,
  crypto_amount     NUMERIC(78, 0) NOT NULL,
  crypto_decimals   SMALLINT NOT NULL,

  -- Exact rational: fiat-per-crypto or crypto-per-fiat as the direction implies.
  rate_numerator    NUMERIC(78, 0) NOT NULL,
  rate_denominator  NUMERIC(78, 0) NOT NULL,

  fee_total         NUMERIC(78, 0) NOT NULL DEFAULT 0,
  fee_asset         VARCHAR(16) NOT NULL,
  fee_decimals      SMALLINT NOT NULL,
  -- Per-component fees (provider, network, spread, Echo) as base-unit strings.
  fee_breakdown     JSONB NOT NULL DEFAULT '[]',

  -- The provider's quote id or opaque token, replayed on order creation.
  provider_quote_ref VARCHAR(255),
  provider_snapshot  JSONB NOT NULL DEFAULT '{}',

  status            rail_quote_status NOT NULL DEFAULT 'active',
  -- Short by design on some rails: Avenia fixed-rate quotes live 15 seconds.
  expires_at        TIMESTAMPTZ NOT NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT chk_rail_quotes_fiat_amount CHECK (fiat_amount >= 0),
  CONSTRAINT chk_rail_quotes_crypto_amount CHECK (crypto_amount >= 0),
  CONSTRAINT chk_rail_quotes_fee_total CHECK (fee_total >= 0),
  CONSTRAINT chk_rail_quotes_rate CHECK (rate_numerator > 0 AND rate_denominator > 0),
  CONSTRAINT chk_rail_quotes_fiat_decimals CHECK (fiat_decimals BETWEEN 0 AND 36),
  CONSTRAINT chk_rail_quotes_crypto_decimals CHECK (crypto_decimals BETWEEN 0 AND 36),
  CONSTRAINT chk_rail_quotes_fee_decimals CHECK (fee_decimals BETWEEN 0 AND 36)
);

CREATE INDEX idx_rail_quotes_account ON rail_quotes (account_id, created_at DESC);
CREATE INDEX idx_rail_quotes_status ON rail_quotes (status, expires_at);
CREATE INDEX idx_rail_quotes_provider_ref
  ON rail_quotes (provider, provider_quote_ref)
  WHERE provider_quote_ref IS NOT NULL;

-- ─── Rail orders ─────────────────────────────────────────────────────────────

CREATE TABLE rail_orders (
  id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  account_id          UUID NOT NULL REFERENCES accounts (id),
  user_id             UUID NOT NULL REFERENCES end_users (id),
  rail_quote_id       UUID REFERENCES rail_quotes (id),
  provider            VARCHAR(32) NOT NULL,
  direction           movement_direction NOT NULL,
  corridor            VARCHAR(8) NOT NULL,

  fiat_currency       CHAR(3) NOT NULL,
  fiat_amount         NUMERIC(78, 0) NOT NULL,
  fiat_decimals       SMALLINT NOT NULL,

  asset               VARCHAR(16) NOT NULL,
  chain               VARCHAR(32) NOT NULL,
  crypto_amount       NUMERIC(78, 0) NOT NULL,
  crypto_decimals     SMALLINT NOT NULL,

  -- The user's wallet on the crypto leg.
  wallet_id           UUID REFERENCES user_wallets (id),

  -- The provider's id for this order/ticket/transaction. External reference.
  provider_ref        VARCHAR(255),
  -- Our unique reference, sent to the provider on create. This is what makes a
  -- create safe to reconcile: if the response is lost we can ask the provider
  -- about *our* reference rather than retrying blind (rule 17).
  external_reference  VARCHAR(255) NOT NULL,
  idempotency_key     UUID,

  -- The PaymentInstruction the user must act on: PIX brCode, UPI details, a
  -- bank transfer, or an exact ERC-20 send. Shape per adapters/contracts.
  instructions        JSONB NOT NULL DEFAULT '{}',
  instructions_expire_at TIMESTAMPTZ,

  status              movement_status NOT NULL DEFAULT 'created',
  -- Provider's native status, metadata only. Never the authoritative state.
  provider_status     VARCHAR(64),
  failure_reason      TEXT,
  -- Some rails refund on-chain instead of completing; that is not a failure
  -- with nothing to show, so the refund is recorded explicitly.
  refund_tx_hash      VARCHAR(66),

  submitted_at        TIMESTAMPTZ,
  confirmed_at        TIMESTAMPTZ,
  failed_at           TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT uq_rail_orders_external_reference UNIQUE (provider, external_reference),
  CONSTRAINT chk_rail_orders_fiat_amount CHECK (fiat_amount >= 0),
  CONSTRAINT chk_rail_orders_crypto_amount CHECK (crypto_amount >= 0),
  CONSTRAINT chk_rail_orders_fiat_decimals CHECK (fiat_decimals BETWEEN 0 AND 36),
  CONSTRAINT chk_rail_orders_crypto_decimals CHECK (crypto_decimals BETWEEN 0 AND 36),
  -- A terminal failure has to say why; an ambiguous failure is unreconcilable.
  CONSTRAINT chk_rail_orders_failure_reason
    CHECK (status <> 'failed' OR failure_reason IS NOT NULL)
);

CREATE INDEX idx_rail_orders_account ON rail_orders (account_id, created_at DESC);
CREATE INDEX idx_rail_orders_status ON rail_orders (status, created_at);
CREATE INDEX idx_rail_orders_user ON rail_orders (user_id, created_at DESC);
CREATE INDEX idx_rail_orders_quote ON rail_orders (rail_quote_id) WHERE rail_quote_id IS NOT NULL;
CREATE UNIQUE INDEX uq_rail_orders_provider_ref
  ON rail_orders (provider, provider_ref)
  WHERE provider_ref IS NOT NULL;
CREATE UNIQUE INDEX uq_rail_orders_idempotency
  ON rail_orders (idempotency_key)
  WHERE idempotency_key IS NOT NULL;
-- Reconciliation sweeps look for anything not yet settled.
CREATE INDEX idx_rail_orders_open
  ON rail_orders (provider, status)
  WHERE status IN ('created', 'pending', 'submitted', 'partially_confirmed');

-- ─── Rail order state history ────────────────────────────────────────────────

-- Every transition, with the reason that caused it (rule 27), and the webhook
-- that triggered it where there was one. Append-only: the history of a money
-- movement is not something a later provider state may overwrite (rule 7).
CREATE TABLE rail_order_events (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  rail_order_id     UUID NOT NULL REFERENCES rail_orders (id),
  -- NULL only for the row recording creation.
  from_status       movement_status,
  to_status         movement_status NOT NULL,
  -- A MovementTransitionReason value from domain/movement-state.ts.
  reason            VARCHAR(64) NOT NULL,
  provider_status   VARCHAR(64),
  webhook_inbox_id  UUID REFERENCES webhook_inbox (id),
  metadata          JSONB NOT NULL DEFAULT '{}',
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_rail_order_events_order
  ON rail_order_events (rail_order_id, created_at);

CREATE OR REPLACE FUNCTION prevent_append_only_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION '% is append-only: % not allowed', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'integrity_constraint_violation';
END;
$$;

CREATE TRIGGER trg_rail_order_events_no_update
  BEFORE UPDATE ON rail_order_events
  FOR EACH ROW
  EXECUTE FUNCTION prevent_append_only_mutation();

CREATE TRIGGER trg_rail_order_events_no_delete
  BEFORE DELETE ON rail_order_events
  FOR EACH ROW
  EXECUTE FUNCTION prevent_append_only_mutation();

REVOKE UPDATE, DELETE ON rail_order_events FROM PUBLIC;
