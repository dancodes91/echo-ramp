-- Integrator API key prefix for ops display. Secrets stay encrypted; only the
-- first characters of the public key are shown after create/rotate.

ALTER TABLE integrator_accounts
  ADD COLUMN IF NOT EXISTS api_key_prefix VARCHAR(32) NOT NULL DEFAULT '';
