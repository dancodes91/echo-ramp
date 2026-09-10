-- 015: The hub layer's spine — which providers an account is connected to, and
-- the Privy identity behind a platform login.
--
-- A connection is per (account, provider, capability) rather than per provider,
-- because the same provider can be live for one capability and pending for
-- another: Privy payouts can be approved while its KYB is still in review. A
-- pending connection must never disable a working one.

-- ─── Canonical verification status ───────────────────────────────────────────

-- Shared by every provider's KYC/KYB state. Provider-native statuses are kept
-- as metadata only; this is the authoritative value (see domain/verification-state.ts).
CREATE TYPE verification_status AS ENUM (
  'not_started',
  'pending',
  'in_review',
  'approved',
  'rejected',
  'expired'
);

CREATE TYPE verification_subject_type AS ENUM ('individual', 'business');

-- ─── Provider connections ────────────────────────────────────────────────────

CREATE TYPE provider_connection_status AS ENUM (
  'pending',
  'active',
  'suspended',
  'failed',
  'disconnected'
);

CREATE TABLE provider_connections (
  id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  account_id          UUID NOT NULL REFERENCES accounts (id),
  provider            VARCHAR(32) NOT NULL,
  -- One of the ProviderCapability values: wallet, kyc, fiat_in, fiat_out,
  -- bank_account, swap, earn.
  capability          VARCHAR(32) NOT NULL,
  -- The provider's own id for this relationship (Avenia subAccountId, Privy
  -- user id, OnMeta user id). An external reference, never a primary key.
  external_ref        VARCHAR(255),
  status              provider_connection_status NOT NULL DEFAULT 'pending',
  -- Each provider owns its own verification; Echo records the outcome and
  -- gates the UI on it rather than making a compliance decision itself.
  verification_status verification_status NOT NULL DEFAULT 'not_started',
  -- Provider's native status string, for support and reconciliation only.
  provider_status     VARCHAR(64),
  fee_band            VARCHAR(32),
  failure_reason      TEXT,
  metadata            JSONB NOT NULL DEFAULT '{}',
  connected_at        TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_provider_connection UNIQUE (account_id, provider, capability)
);

CREATE INDEX idx_provider_connections_account
  ON provider_connections (account_id, status);
CREATE INDEX idx_provider_connections_provider
  ON provider_connections (provider, capability, status);
CREATE INDEX idx_provider_connections_external_ref
  ON provider_connections (provider, external_ref)
  WHERE external_ref IS NOT NULL;

-- ─── Privy identities ────────────────────────────────────────────────────────

-- The Privy DID is an external reference; end_users.id stays primary.
--
-- The DID also lives on end_users.integrator_user_id for platform logins, but
-- that column is scoped to an integrator. Privy webhooks arrive carrying only a
-- DID, so resolution needs an integrator-independent lookup, which is what this
-- table provides. This table is authoritative for the DID-to-user mapping.
CREATE TABLE privy_identities (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id           UUID NOT NULL REFERENCES end_users (id),
  privy_did         VARCHAR(255) NOT NULL,
  -- Privy's internal user id, when it differs from the DID.
  privy_user_id     VARCHAR(255),
  kyc_status        verification_status NOT NULL DEFAULT 'not_started',
  subject_type      verification_subject_type NOT NULL DEFAULT 'individual',
  -- Privy's granted capability set (payin_fiat, payout_fiat, ...). These gate
  -- the UI: Echo reports what the provider allows, it does not decide.
  capabilities      JSONB NOT NULL DEFAULT '{}',
  -- No document data, only the status envelope needed for support.
  provider_snapshot JSONB NOT NULL DEFAULT '{}',
  kyc_updated_at    TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_privy_identity_user UNIQUE (user_id),
  CONSTRAINT uq_privy_identity_did UNIQUE (privy_did)
);

CREATE INDEX idx_privy_identities_kyc_status ON privy_identities (kyc_status);
