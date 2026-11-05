-- 032: Safe treasury and trade multisigs.
--
-- These tables do not reference a trade. A later migration links a proposal
-- to an effective terms version and a milestone. A proposal in this migration
-- can be a standalone Sepolia transfer.
--
-- invalidated is an application status. It is not an on-chain cancellation.
-- amount_base is integer token base units, never a decimal string.

CREATE TYPE safe_kind AS ENUM ('treasury', 'trade');

CREATE TYPE safe_deployment_status AS ENUM (
  'predicted',
  'deployment_pending',
  'deployed',
  'deployment_failed'
);

CREATE TYPE safe_proposal_kind AS ENUM (
  'funding',
  'release',
  'refund',
  'transfer',
  'nonce_replacement'
);

CREATE TYPE safe_proposal_status AS ENUM (
  'proposed',
  'signed',
  'submitted',
  'confirmed',
  'failed',
  'invalidated',
  'replaced',
  'nonce_consumed',
  'pending_reconciliation'
);

CREATE TABLE safes (
  id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  kind                safe_kind NOT NULL,
  account_id          UUID REFERENCES accounts (id),
  chain               TEXT NOT NULL,
  salt_nonce          TEXT NOT NULL,
  predicted_address   TEXT NOT NULL,
  threshold           INTEGER NOT NULL,
  owners              JSONB NOT NULL,
  deployment_tx_hash  TEXT,
  deployment_status   safe_deployment_status NOT NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT safes_treasury_has_account CHECK (
    (kind = 'treasury' AND account_id IS NOT NULL) OR kind = 'trade'
  ),
  CONSTRAINT safes_threshold_positive CHECK (threshold >= 2)
);

CREATE UNIQUE INDEX uq_safes_chain_address ON safes (chain, predicted_address);
CREATE UNIQUE INDEX uq_safes_treasury_account ON safes (account_id) WHERE kind = 'treasury';

CREATE TABLE safe_proposals (
  id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  safe_id             UUID NOT NULL REFERENCES safes (id),
  kind                safe_proposal_kind NOT NULL,
  chain               TEXT NOT NULL,
  token_address       TEXT NOT NULL,
  token_symbol        TEXT NOT NULL,
  display_currency    TEXT NOT NULL DEFAULT 'USD',
  recipient           TEXT NOT NULL,
  amount_base         NUMERIC(78, 0) NOT NULL,
  decimals            SMALLINT NOT NULL,
  nonce               INTEGER NOT NULL,
  safe_tx_hash        TEXT NOT NULL,
  execution_tx_hash   TEXT,
  status              safe_proposal_status NOT NULL,
  safe_tx             JSONB NOT NULL,
  signatures          JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT safe_proposals_amount_nonnegative CHECK (amount_base >= 0),
  CONSTRAINT safe_proposals_decimals_sane CHECK (decimals >= 0 AND decimals <= 36)
);

CREATE UNIQUE INDEX uq_safe_proposals_hash ON safe_proposals (safe_id, safe_tx_hash);
CREATE INDEX idx_safe_proposals_safe ON safe_proposals (safe_id, created_at);
