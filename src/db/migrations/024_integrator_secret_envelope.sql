-- Integrator Server API credentials: unique key hashes, display prefix, encrypted secrets.

ALTER TABLE integrator_accounts
  ADD COLUMN IF NOT EXISTS api_key_prefix VARCHAR(32) NOT NULL DEFAULT '';

CREATE UNIQUE INDEX IF NOT EXISTS uq_integrator_api_key_hash
  ON integrator_accounts (api_key_hash);
