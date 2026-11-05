-- 033: shared counterparty workspaces and trades.
--
-- Workspace membership does not grant access to every trade.
-- Guest access is view_message or view_message_attach.
-- Neither guest level is a commercial signature or a Safe signature.
-- Private finance is stored apart from the shared trade and is not joined
-- into another business's response.
-- usd_cents is an integer count of USD cents.
-- trade_activity is append-only.

CREATE TYPE workspace_status AS ENUM ('pending', 'active', 'declined', 'closed');
CREATE TYPE workspace_role AS ENUM ('admin', 'member');
CREATE TYPE workspace_member_status AS ENUM ('active', 'removed');
CREATE TYPE workspace_invitation_status AS ENUM ('pending', 'accepted', 'declined', 'expired');
CREATE TYPE trade_access AS ENUM ('view_message', 'view_message_attach');
CREATE TYPE trade_commercial_phase AS ENUM ('negotiating', 'terms_locked', 'executing', 'frozen', 'closed');
CREATE TYPE trade_escrow_status AS ENUM (
  'agreed',
  'awaiting_funds',
  'funded',
  'released',
  'refunded',
  'closed',
  'lapsed'
);

CREATE TABLE counterparty_workspaces (
  id                      UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  integrator_id           UUID NOT NULL REFERENCES integrator_accounts (id),
  initiator_account_id    UUID NOT NULL REFERENCES accounts (id),
  counterparty_account_id UUID REFERENCES accounts (id),
  status                  workspace_status NOT NULL DEFAULT 'pending',
  created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT workspaces_distinct_businesses CHECK (
    counterparty_account_id IS NULL OR initiator_account_id <> counterparty_account_id
  )
);

CREATE UNIQUE INDEX uq_workspaces_business_pair
  ON counterparty_workspaces (initiator_account_id, counterparty_account_id)
  WHERE counterparty_account_id IS NOT NULL;
CREATE INDEX idx_workspaces_counterparty ON counterparty_workspaces (counterparty_account_id);

CREATE TABLE workspace_members (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  workspace_id  UUID NOT NULL REFERENCES counterparty_workspaces (id),
  user_id       UUID NOT NULL REFERENCES end_users (id),
  account_id    UUID REFERENCES accounts (id),
  role          workspace_role NOT NULL,
  status        workspace_member_status NOT NULL DEFAULT 'active',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_workspace_member UNIQUE (workspace_id, user_id)
);

CREATE INDEX idx_workspace_members_user ON workspace_members (user_id, status);

CREATE TABLE workspace_invitations (
  id                 UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  workspace_id       UUID NOT NULL REFERENCES counterparty_workspaces (id),
  email              TEXT,
  target_account_id  UUID REFERENCES accounts (id),
  token_hash         TEXT NOT NULL UNIQUE,
  status             workspace_invitation_status NOT NULL DEFAULT 'pending',
  expires_at         TIMESTAMPTZ NOT NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT workspace_invitation_target CHECK (email IS NOT NULL OR target_account_id IS NOT NULL)
);

CREATE INDEX idx_workspace_invitations_workspace ON workspace_invitations (workspace_id, status);

CREATE TABLE workspace_messages (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  workspace_id    UUID NOT NULL REFERENCES counterparty_workspaces (id),
  author_user_id  UUID NOT NULL REFERENCES end_users (id),
  body            TEXT NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT workspace_messages_body CHECK (char_length(body) BETWEEN 1 AND 4000)
);

CREATE INDEX idx_workspace_messages_workspace ON workspace_messages (workspace_id, created_at);

CREATE TABLE trades (
  id                    UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  workspace_id          UUID NOT NULL REFERENCES counterparty_workspaces (id),
  importer_account_id   UUID NOT NULL REFERENCES accounts (id),
  exporter_account_id   UUID NOT NULL REFERENCES accounts (id),
  reference             TEXT NOT NULL,
  goods                 TEXT NOT NULL,
  usd_cents             NUMERIC(78, 0) NOT NULL,
  commercial_phase      trade_commercial_phase NOT NULL DEFAULT 'negotiating',
  escrow_status         trade_escrow_status NOT NULL DEFAULT 'agreed',
  reviewer_name         TEXT NOT NULL,
  funding_deadline      DATE,
  performance_deadline  DATE,
  created_by            UUID NOT NULL REFERENCES end_users (id),
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT trades_distinct_parties CHECK (importer_account_id <> exporter_account_id),
  CONSTRAINT trades_usd_cents_nonnegative CHECK (usd_cents >= 0)
);

CREATE INDEX idx_trades_workspace ON trades (workspace_id, created_at);

CREATE TABLE trade_terms_versions (
  id                       UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  trade_id                 UUID NOT NULL REFERENCES trades (id),
  version                  INTEGER NOT NULL,
  note                     TEXT NOT NULL DEFAULT '',
  proposed_by_account_id   UUID REFERENCES accounts (id),
  importer_signed_at       TIMESTAMPTZ,
  exporter_signed_at       TIMESTAMPTZ,
  locked_at                TIMESTAMPTZ,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_trade_terms_version UNIQUE (trade_id, version)
);

CREATE TABLE trade_milestones (
  id                   UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  trade_id             UUID NOT NULL REFERENCES trades (id),
  position             INTEGER NOT NULL,
  title                TEXT NOT NULL,
  usd_cents            NUMERIC(78, 0) NOT NULL,
  evidence_kind        TEXT NOT NULL,
  dispute_window_days  INTEGER NOT NULL DEFAULT 7,
  task_status          TEXT NOT NULL DEFAULT 'open',
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT trade_milestones_usd_nonnegative CHECK (usd_cents >= 0),
  CONSTRAINT uq_trade_milestone_position UNIQUE (trade_id, position)
);

CREATE TABLE trade_participants (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  trade_id        UUID NOT NULL REFERENCES trades (id),
  user_id         UUID REFERENCES end_users (id),
  account_id      UUID REFERENCES accounts (id),
  email           TEXT,
  name            TEXT NOT NULL,
  organization    TEXT NOT NULL,
  access          trade_access NOT NULL,
  can_sign_terms  BOOLEAN NOT NULL DEFAULT FALSE,
  can_sign_safe   BOOLEAN NOT NULL DEFAULT FALSE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT trade_participants_identity CHECK (user_id IS NOT NULL OR email IS NOT NULL)
);

CREATE INDEX idx_trade_participants_trade ON trade_participants (trade_id);
CREATE INDEX idx_trade_participants_user ON trade_participants (user_id);

CREATE TABLE trade_messages (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  trade_id        UUID NOT NULL REFERENCES trades (id),
  author_user_id  UUID NOT NULL REFERENCES end_users (id),
  body            TEXT NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT trade_messages_body CHECK (char_length(body) BETWEEN 1 AND 4000)
);

CREATE INDEX idx_trade_messages_trade ON trade_messages (trade_id, created_at);

CREATE TABLE trade_documents (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  trade_id          UUID NOT NULL REFERENCES trades (id),
  milestone_id      UUID REFERENCES trade_milestones (id),
  name              TEXT NOT NULL,
  media_type        TEXT NOT NULL,
  size_bytes        INTEGER NOT NULL,
  added_by_user_id  UUID NOT NULL REFERENCES end_users (id),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT trade_documents_size CHECK (size_bytes > 0)
);

CREATE INDEX idx_trade_documents_trade ON trade_documents (trade_id);

CREATE TABLE trade_activity (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  trade_id    UUID NOT NULL REFERENCES trades (id),
  body        TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_trade_activity_trade ON trade_activity (trade_id, created_at);

CREATE OR REPLACE FUNCTION prevent_trade_activity_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'trade activity is append-only';
END;
$$;

CREATE TRIGGER trg_trade_activity_no_update
  BEFORE UPDATE ON trade_activity
  FOR EACH ROW EXECUTE FUNCTION prevent_trade_activity_mutation();

CREATE TRIGGER trg_trade_activity_no_delete
  BEFORE DELETE ON trade_activity
  FOR EACH ROW EXECUTE FUNCTION prevent_trade_activity_mutation();

CREATE TABLE trade_private_finance (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  trade_id    UUID NOT NULL REFERENCES trades (id),
  account_id  UUID NOT NULL REFERENCES accounts (id),
  finance_kind TEXT NOT NULL,
  payload     JSONB NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_trade_private_finance UNIQUE (trade_id, account_id),
  CONSTRAINT trade_private_finance_kind CHECK (finance_kind IN ('bridge', 'factoring'))
);
