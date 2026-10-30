-- 031: N3XT business payments and escrow agreements.
--
-- Amounts are integer USD cents (decimals = 2) in NUMERIC(78, 0), the same
-- base-unit column the ledger uses. A provider payment id is an external
-- reference. History rows are updated in place for status only; amount_base
-- is not rewritten when N3XT reports a later state.
--
-- One live N3XT business links to one Rheza account. A disconnected row keeps
-- its external_ref for the audit trail and does not block a later link.

CREATE TYPE business_payment_kind AS ENUM (
  'instant',
  'escrow',
  'fee',
  'deposit',
  'internal'
);

CREATE TYPE business_payment_direction AS ENUM ('out', 'in', 'internal');

CREATE TYPE business_payment_status AS ENUM (
  'created',
  'submitted',
  'pending',
  'completed',
  'failed',
  'cancelled',
  'unknown'
);

CREATE TYPE escrow_role AS ENUM ('payer', 'recipient');

CREATE TYPE escrow_status AS ENUM (
  'created',
  'submitted',
  'pending_acceptance',
  'locked',
  'fulfillment_pending',
  'cancellation_pending',
  'completed',
  'cancelled',
  'failed',
  'unknown'
);

CREATE TABLE business_payments (
  id                         UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  account_id                 UUID NOT NULL REFERENCES accounts (id),
  provider                   VARCHAR(32) NOT NULL,
  provider_payment_id        VARCHAR(255),
  kind                       business_payment_kind NOT NULL,
  direction                  business_payment_direction NOT NULL,
  counterparty_business_ref  VARCHAR(255),
  counterparty_name          VARCHAR(255),
  sender_wallet_ref          VARCHAR(255),
  amount_base                NUMERIC(78, 0) NOT NULL,
  decimals                   SMALLINT NOT NULL,
  currency                   VARCHAR(8) NOT NULL DEFAULT 'USD',
  status                     business_payment_status NOT NULL,
  provider_status            VARCHAR(64),
  idempotency_key            VARCHAR(255),
  description                TEXT,
  failure_reason             TEXT,
  metadata                   JSONB NOT NULL DEFAULT '{}',
  created_at                 TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                 TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT business_payments_decimals_check CHECK (decimals >= 0 AND decimals <= 36),
  CONSTRAINT business_payments_amount_check CHECK (amount_base >= 0)
);

CREATE UNIQUE INDEX uq_business_payments_provider
  ON business_payments (account_id, provider, provider_payment_id)
  WHERE provider_payment_id IS NOT NULL;

CREATE UNIQUE INDEX uq_business_payments_idempotency
  ON business_payments (account_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX idx_business_payments_account
  ON business_payments (account_id, created_at DESC);

CREATE INDEX idx_business_payments_open
  ON business_payments (account_id, status)
  WHERE status IN ('created', 'submitted', 'pending', 'unknown');

CREATE TABLE escrow_agreements (
  id                         UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  account_id                 UUID NOT NULL REFERENCES accounts (id),
  provider                   VARCHAR(32) NOT NULL,
  role                       escrow_role NOT NULL,
  counterparty_business_ref  VARCHAR(255) NOT NULL,
  counterparty_name          VARCHAR(255),
  trade_ref                  VARCHAR(255),
  milestone_ref              VARCHAR(255),
  provider_programmable_id   VARCHAR(255),
  provider_contract_id       VARCHAR(255),
  provider_delivery_id       VARCHAR(255),
  provider_cancellation_id   VARCHAR(255),
  amount_base                NUMERIC(78, 0) NOT NULL,
  decimals                   SMALLINT NOT NULL,
  currency                   VARCHAR(8) NOT NULL DEFAULT 'USD',
  status                     escrow_status NOT NULL,
  provider_status            VARCHAR(64),
  idempotency_key            VARCHAR(255),
  description                TEXT,
  failure_reason             TEXT,
  metadata                   JSONB NOT NULL DEFAULT '{}',
  created_at                 TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                 TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT escrow_agreements_decimals_check CHECK (decimals >= 0 AND decimals <= 36),
  CONSTRAINT escrow_agreements_amount_check CHECK (amount_base >= 0)
);

CREATE UNIQUE INDEX uq_escrow_provider
  ON escrow_agreements (account_id, provider, provider_programmable_id)
  WHERE provider_programmable_id IS NOT NULL;

CREATE UNIQUE INDEX uq_escrow_idempotency
  ON escrow_agreements (account_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX idx_escrow_account
  ON escrow_agreements (account_id, created_at DESC);

CREATE INDEX idx_escrow_open
  ON escrow_agreements (account_id, status)
  WHERE status IN (
    'created',
    'submitted',
    'pending_acceptance',
    'locked',
    'fulfillment_pending',
    'cancellation_pending',
    'unknown'
  );

CREATE UNIQUE INDEX uq_provider_connections_n3xt_business
  ON provider_connections (provider, external_ref)
  WHERE provider = 'n3xt' AND external_ref IS NOT NULL AND status = 'active';
