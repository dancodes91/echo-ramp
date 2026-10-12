ALTER TABLE idempotency_keys
  ALTER COLUMN key TYPE VARCHAR(255) USING key::text;

ALTER TABLE transfers
  ADD COLUMN idempotency_key VARCHAR(255),
  ADD COLUMN request_fingerprint VARCHAR(64);

UPDATE transfers
SET idempotency_key = 'legacy:' || id::text,
    request_fingerprint = md5(id::text) || md5(id::text)
WHERE session_id IS NULL;

ALTER TABLE transfers
  ALTER COLUMN source_account_id SET NOT NULL,
  ALTER COLUMN destination_account_id SET NOT NULL;

ALTER TABLE user_wallets
  ADD CONSTRAINT uq_user_wallet_id_account UNIQUE (id, account_id);

ALTER TABLE transfers
  ADD CONSTRAINT fk_transfers_source_wallet_account
    FOREIGN KEY (source_wallet_id, source_account_id)
    REFERENCES user_wallets (id, account_id),
  ADD CONSTRAINT fk_transfers_destination_wallet_account
    FOREIGN KEY (destination_wallet_id, destination_account_id)
    REFERENCES user_wallets (id, account_id),
  ADD CONSTRAINT transfers_account_idempotency_check
    CHECK (
      (session_id IS NOT NULL AND idempotency_key IS NULL AND request_fingerprint IS NULL)
      OR
      (session_id IS NULL AND idempotency_key IS NOT NULL AND request_fingerprint IS NOT NULL)
    );

CREATE UNIQUE INDEX uq_transfers_source_account_idempotency
  ON transfers (source_account_id, idempotency_key)
  WHERE session_id IS NULL;
