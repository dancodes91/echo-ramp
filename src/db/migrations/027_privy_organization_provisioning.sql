-- Per-business Privy administration. Organization wallets are administered by
-- a client-owned quorum; this table never stores authorization/private keys.
CREATE TABLE privy_organization_provisioning (
  account_id              UUID PRIMARY KEY REFERENCES accounts (id),
  key_quorum_id           VARCHAR(255),
  organization_id         VARCHAR(255),
  authorization_threshold INTEGER NOT NULL,
  roster_metadata         JSONB NOT NULL DEFAULT '{}',
  status                  VARCHAR(32) NOT NULL DEFAULT 'pending_quorum',
  last_error_code         VARCHAR(128),
  created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_privy_org_threshold CHECK (authorization_threshold > 1),
  CONSTRAINT chk_privy_org_status CHECK (
    status IN ('pending_quorum', 'quorum_created', 'active', 'failed')
  )
);

CREATE UNIQUE INDEX uq_privy_org_quorum_ref
  ON privy_organization_provisioning (key_quorum_id)
  WHERE key_quorum_id IS NOT NULL;

CREATE UNIQUE INDEX uq_privy_org_ref
  ON privy_organization_provisioning (organization_id)
  WHERE organization_id IS NOT NULL;
