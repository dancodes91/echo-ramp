-- 020: Link confirmed EVM transfers to the append-only ledger without losing
-- base-unit precision.
--
-- Legacy ledger rows are session-shaped and store a display decimal. Platform
-- wallet activity may have no legacy session, so session_id becomes optional.
-- New chain events carry the exact NUMERIC(78,0) amount as well; the old amount
-- remains populated for backward-compatible reporting only.

ALTER TABLE ledger_events
  ALTER COLUMN session_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS chain_transaction_id UUID REFERENCES chain_transactions (id),
  ADD COLUMN IF NOT EXISTS amount_base NUMERIC(78, 0),
  ADD COLUMN IF NOT EXISTS amount_decimals SMALLINT;

ALTER TABLE ledger_events
  DROP CONSTRAINT IF EXISTS chk_ledger_events_base_amount_pair;
ALTER TABLE ledger_events
  ADD CONSTRAINT chk_ledger_events_base_amount_pair
  CHECK ((amount_base IS NULL) = (amount_decimals IS NULL));

ALTER TABLE ledger_events
  DROP CONSTRAINT IF EXISTS chk_ledger_events_amount_decimals;
ALTER TABLE ledger_events
  ADD CONSTRAINT chk_ledger_events_amount_decimals
  CHECK (amount_decimals IS NULL OR amount_decimals BETWEEN 0 AND 36);

ALTER TABLE chain_transactions
  ADD COLUMN IF NOT EXISTS initiated_by UUID REFERENCES end_users (id);

CREATE INDEX idx_chain_transactions_initiated_by
  ON chain_transactions (initiated_by)
  WHERE initiated_by IS NOT NULL;

-- Exactly one settlement ledger row may be emitted for a watched transfer.
CREATE UNIQUE INDEX uq_ledger_events_chain_transaction
  ON ledger_events (chain_transaction_id)
  WHERE chain_transaction_id IS NOT NULL;

CREATE INDEX idx_ledger_events_chain_transaction
  ON ledger_events (chain_transaction_id)
  WHERE chain_transaction_id IS NOT NULL;

-- A client may report the same expected transfer repeatedly while it is being
-- confirmed. Its eventual log_index must not make that create non-idempotent.
CREATE UNIQUE INDEX uq_chain_transactions_expected_transfer
  ON chain_transactions (
    chain, tx_hash, account_id, direction, to_address, token_address, amount
  );
