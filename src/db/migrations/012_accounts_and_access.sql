-- UBO account model: person (end_users) vs financial account (accounts)

CREATE TYPE account_type AS ENUM ('personal', 'business');
CREATE TYPE account_status AS ENUM ('active', 'pending', 'closed');
CREATE TYPE account_access_role AS ENUM ('owner', 'admin', 'viewer');
CREATE TYPE account_access_status AS ENUM ('active', 'revoked');

CREATE TABLE accounts (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  integrator_id   UUID NOT NULL REFERENCES integrator_accounts (id),
  type            account_type NOT NULL,
  display_name    VARCHAR(255) NOT NULL,
  owner_user_id   UUID NOT NULL REFERENCES end_users (id),
  status          account_status NOT NULL DEFAULT 'active',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_accounts_integrator ON accounts (integrator_id);
CREATE INDEX idx_accounts_owner ON accounts (owner_user_id);
CREATE UNIQUE INDEX uq_accounts_personal_owner
  ON accounts (owner_user_id)
  WHERE type = 'personal';

CREATE TABLE account_access (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  account_id      UUID NOT NULL REFERENCES accounts (id),
  user_id         UUID NOT NULL REFERENCES end_users (id),
  role            account_access_role NOT NULL,
  status          account_access_status NOT NULL DEFAULT 'active',
  granted_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  granted_by      UUID REFERENCES end_users (id),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_account_access UNIQUE (account_id, user_id)
);

CREATE INDEX idx_account_access_user ON account_access (user_id, status);
CREATE INDEX idx_account_access_account ON account_access (account_id, status);

-- One personal account + owner access per existing person
INSERT INTO accounts (integrator_id, type, display_name, owner_user_id, status)
SELECT u.integrator_id, 'personal', 'Personal', u.id, 'active'
FROM end_users u;

INSERT INTO account_access (account_id, user_id, role, status, granted_by)
SELECT a.id, a.owner_user_id, 'owner', 'active', a.owner_user_id
FROM accounts a
WHERE a.type = 'personal';

ALTER TABLE sessions
  ADD COLUMN IF NOT EXISTS account_id UUID REFERENCES accounts (id);

ALTER TABLE user_wallets
  ADD COLUMN IF NOT EXISTS account_id UUID REFERENCES accounts (id);

ALTER TABLE user_bank_links
  ADD COLUMN IF NOT EXISTS account_id UUID REFERENCES accounts (id);

ALTER TABLE user_named_fiat_accounts
  ADD COLUMN IF NOT EXISTS account_id UUID REFERENCES accounts (id);

ALTER TABLE ledger_events
  ADD COLUMN IF NOT EXISTS account_id UUID REFERENCES accounts (id);

ALTER TABLE transfers
  ADD COLUMN IF NOT EXISTS source_account_id UUID REFERENCES accounts (id),
  ADD COLUMN IF NOT EXISTS destination_account_id UUID REFERENCES accounts (id);

ALTER TABLE compliance_packs
  ADD COLUMN IF NOT EXISTS account_id UUID REFERENCES accounts (id);

ALTER TABLE compliance_submissions
  ADD COLUMN IF NOT EXISTS account_id UUID REFERENCES accounts (id);

UPDATE sessions s
SET account_id = a.id
FROM accounts a
WHERE a.owner_user_id = s.user_id AND a.type = 'personal' AND s.account_id IS NULL;

UPDATE user_wallets w
SET account_id = a.id
FROM accounts a
WHERE a.owner_user_id = w.user_id AND a.type = 'personal' AND w.account_id IS NULL;

UPDATE user_bank_links b
SET account_id = a.id
FROM accounts a
WHERE a.owner_user_id = b.user_id AND a.type = 'personal' AND b.account_id IS NULL;

UPDATE user_named_fiat_accounts n
SET account_id = a.id
FROM accounts a
WHERE a.owner_user_id = n.user_id AND a.type = 'personal' AND n.account_id IS NULL;

-- 009 blocks UPDATE on ledger_events. Disable only for this one-time backfill.
ALTER TABLE ledger_events DISABLE TRIGGER trg_ledger_events_no_update;
UPDATE ledger_events le
SET account_id = a.id
FROM accounts a
WHERE a.owner_user_id = le.user_id AND a.type = 'personal' AND le.account_id IS NULL;
ALTER TABLE ledger_events ENABLE TRIGGER trg_ledger_events_no_update;

UPDATE transfers t
SET source_account_id = sw.account_id,
    destination_account_id = dw.account_id
FROM user_wallets sw, user_wallets dw
WHERE t.source_wallet_id = sw.id
  AND t.destination_wallet_id = dw.id
  AND t.source_account_id IS NULL;

ALTER TABLE sessions
  ALTER COLUMN account_id SET NOT NULL;

ALTER TABLE user_wallets
  ALTER COLUMN account_id SET NOT NULL;

ALTER TABLE user_bank_links
  ALTER COLUMN account_id SET NOT NULL;

ALTER TABLE user_named_fiat_accounts
  ALTER COLUMN account_id SET NOT NULL;

ALTER TABLE user_wallets DROP CONSTRAINT IF EXISTS uq_user_wallet;
ALTER TABLE user_wallets
  ADD CONSTRAINT uq_account_wallet UNIQUE (account_id, address, chain);

CREATE INDEX idx_sessions_account ON sessions (account_id);
CREATE INDEX idx_wallets_account ON user_wallets (account_id);
CREATE INDEX idx_bank_links_account ON user_bank_links (account_id);
CREATE INDEX idx_named_accounts_account ON user_named_fiat_accounts (account_id);
CREATE INDEX idx_ledger_account ON ledger_events (account_id);
CREATE INDEX idx_transfers_source_account ON transfers (source_account_id);
CREATE INDEX idx_transfers_destination_account ON transfers (destination_account_id);
