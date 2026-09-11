-- 023: Host-supplied on-ramp settlement destination + Echo-owned KYB pack.
--
-- Settlement for partner embeds lives on sessions.metadata.settlement (Zod on
-- read). First-party embeds store the same object on accounts.settlement.
-- Rail orders record the resolved destination for audit.
--
-- KYB pack is Echo's capture-once business dossier. Per-rail status stays on
-- provider_connections. Sumsub is an optional adapter, not the pack store.

ALTER TABLE accounts
  ADD COLUMN IF NOT EXISTS settlement JSONB;

ALTER TABLE rail_orders
  ADD COLUMN IF NOT EXISTS settlement_mode VARCHAR(32),
  ADD COLUMN IF NOT EXISTS settlement_address VARCHAR(42);

CREATE TABLE account_kyb_packs (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  account_id    UUID NOT NULL UNIQUE REFERENCES accounts (id),
  status        VARCHAR(16) NOT NULL DEFAULT 'draft',
  pack          JSONB NOT NULL DEFAULT '{}'::jsonb,
  submitted_at  TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_account_kyb_pack_status CHECK (status IN ('draft', 'submitted'))
);

CREATE INDEX idx_account_kyb_packs_account ON account_kyb_packs (account_id);
