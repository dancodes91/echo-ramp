-- Trade document bytes live in object storage. Postgres keeps the metadata,
-- the storage key, and the SHA-256 the uploader declared and storage verified.
-- Rows written before this migration stay metadata_only.

ALTER TABLE trade_documents
  ADD COLUMN storage_status TEXT NOT NULL DEFAULT 'metadata_only',
  ADD COLUMN storage_provider TEXT,
  ADD COLUMN storage_key TEXT,
  ADD COLUMN sha256 TEXT,
  ADD COLUMN stored_at TIMESTAMPTZ,
  ADD CONSTRAINT trade_documents_storage_status
    CHECK (storage_status IN ('metadata_only', 'pending_upload', 'stored')),
  ADD CONSTRAINT trade_documents_sha256_hex
    CHECK (sha256 IS NULL OR sha256 ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT trade_documents_storage_fields
    CHECK (
      storage_status = 'metadata_only'
      OR (storage_provider IS NOT NULL AND storage_key IS NOT NULL AND sha256 IS NOT NULL)
    ),
  ADD CONSTRAINT trade_documents_stored_at
    CHECK (storage_status <> 'stored' OR stored_at IS NOT NULL);

CREATE UNIQUE INDEX uq_trade_documents_storage_key
  ON trade_documents (storage_key)
  WHERE storage_key IS NOT NULL;

-- A direct ERC-20 transfer from an importer wallet to the deployed trade Safe.
-- The report is a claim until the receipt is read. Only a confirmed log that
-- passes the funding rules is written to trade_escrow_transfers as funding.
CREATE TABLE trade_direct_fundings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trade_id UUID NOT NULL REFERENCES trades (id),
  reported_by_user_id UUID NOT NULL REFERENCES end_users (id),
  chain TEXT NOT NULL,
  tx_hash TEXT NOT NULL,
  from_address TEXT NOT NULL,
  to_address TEXT NOT NULL,
  token_symbol TEXT NOT NULL,
  token_address TEXT NOT NULL,
  decimals SMALLINT NOT NULL,
  usd_cents NUMERIC(78, 0) NOT NULL,
  amount_base NUMERIC(78, 0) NOT NULL,
  status TEXT NOT NULL DEFAULT 'submitted',
  confirmations INTEGER NOT NULL DEFAULT 0,
  log_index INTEGER,
  failure_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT trade_direct_fundings_status
    CHECK (status IN ('submitted', 'confirmed', 'unmatched', 'rejected', 'reverted')),
  CONSTRAINT trade_direct_fundings_amounts CHECK (usd_cents > 0 AND amount_base > 0),
  CONSTRAINT trade_direct_fundings_tx_hash CHECK (tx_hash ~ '^0x[0-9a-f]{64}$'),
  UNIQUE (chain, tx_hash)
);

CREATE INDEX idx_trade_direct_fundings_trade ON trade_direct_fundings (trade_id, created_at);

COMMENT ON TABLE trade_direct_fundings IS
  'Reported wallet-to-trade-Safe transfers. submitted means the receipt is not confirmed yet. confirmed means the log was booked as escrow funding. unmatched means the confirmed log broke a funding rule and is held for reconciliation.';

ALTER TABLE trade_escrow_transfers
  ADD COLUMN direct_funding_id UUID REFERENCES trade_direct_fundings (id);

-- One row per transactional email attempt. The recipient address stays on the
-- invitation; this table records delivery state only.
CREATE TABLE outbound_emails (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purpose TEXT NOT NULL,
  invitation_id UUID REFERENCES workspace_invitations (id),
  provider TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL,
  provider_message_id TEXT,
  failure_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT outbound_emails_status CHECK (status IN ('sending', 'sent', 'failed')),
  CONSTRAINT outbound_emails_purpose CHECK (purpose IN ('workspace_invitation'))
);

CREATE INDEX idx_outbound_emails_invitation ON outbound_emails (invitation_id);
