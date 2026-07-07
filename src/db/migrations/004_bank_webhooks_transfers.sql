-- Phase 3: bank links, outbound webhook schema, transfers, payment authorisations

CREATE TYPE bank_link_provider AS ENUM ('plaid_us', 'truelayer_uk', 'tink_eu', 'volt_uk');

CREATE TYPE bank_link_status AS ENUM ('pending', 'linked', 'unlinked');

CREATE TABLE user_bank_links (
  id                        UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id                   UUID NOT NULL REFERENCES end_users (id),
  provider                  bank_link_provider NOT NULL,
  provider_token_encrypted  TEXT,
  provider_item_id          VARCHAR(255),
  provider_account_id       VARCHAR(255),
  masked_account_number     VARCHAR(20),
  institution_name          VARCHAR(100),
  status                    bank_link_status NOT NULL DEFAULT 'pending',
  linked_at                 TIMESTAMPTZ,
  created_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_bank_links_user ON user_bank_links (user_id, status);

CREATE TYPE transfer_status AS ENUM (
  'pending',
  'submitted',
  'confirmed',
  'failed'
);

CREATE TABLE transfers (
  id                    UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  session_id            UUID NOT NULL REFERENCES sessions (id),
  source_wallet_id      UUID NOT NULL REFERENCES user_wallets (id),
  destination_wallet_id UUID NOT NULL REFERENCES user_wallets (id),
  asset                 VARCHAR(10) NOT NULL DEFAULT 'RLUSD',
  amount                DECIMAL(30, 8) NOT NULL,
  tx_hash               VARCHAR(255),
  status                transfer_status NOT NULL DEFAULT 'pending',
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_transfers_session ON transfers (session_id);

CREATE TYPE payment_authorisation_status AS ENUM ('initiated', 'authorised', 'completed', 'failed');

CREATE TABLE user_payment_authorisations (
  id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  order_id            UUID NOT NULL REFERENCES orders (id),
  user_id             UUID NOT NULL REFERENCES end_users (id),
  bank_link_id        UUID NOT NULL REFERENCES user_bank_links (id),
  provider            bank_link_provider NOT NULL,
  payment_intent_id   VARCHAR(255) NOT NULL,
  amount              DECIMAL(30, 8) NOT NULL,
  currency            CHAR(3) NOT NULL,
  status              payment_authorisation_status NOT NULL DEFAULT 'initiated',
  authorised_at       TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_payment_auth_order ON user_payment_authorisations (order_id);
CREATE INDEX idx_payment_auth_user ON user_payment_authorisations (user_id, created_at);

CREATE TYPE webhook_delivery_status AS ENUM ('pending', 'delivered', 'failed');

CREATE TABLE webhook_subscriptions (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  integrator_id     UUID NOT NULL REFERENCES integrator_accounts (id),
  url               TEXT NOT NULL,
  events            TEXT[] NOT NULL DEFAULT '{}',
  secret_encrypted  TEXT,
  enabled           BOOLEAN NOT NULL DEFAULT TRUE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_webhook_subs_integrator ON webhook_subscriptions (integrator_id);

CREATE TABLE webhook_deliveries (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  subscription_id   UUID NOT NULL REFERENCES webhook_subscriptions (id),
  event_type        VARCHAR(50) NOT NULL,
  payload           JSONB NOT NULL,
  status            webhook_delivery_status NOT NULL DEFAULT 'pending',
  attempts          INTEGER NOT NULL DEFAULT 0,
  last_attempt_at   TIMESTAMPTZ,
  response_code     INTEGER,
  response_body     TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_webhook_deliveries_sub_status
  ON webhook_deliveries (subscription_id, status, created_at);
