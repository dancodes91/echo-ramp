-- One row per observed ERC-20 transfer log. A proposal status, signature, or
-- submitted hash is not a row in this table. usd_cents is the commercial USD
-- value of that log, in cents, after the token decimals are applied.

CREATE TABLE trade_escrow_transfers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trade_id UUID NOT NULL REFERENCES trades (id) ON DELETE CASCADE,
  proposal_id UUID REFERENCES safe_proposals (id) ON DELETE SET NULL,
  chain TEXT NOT NULL,
  tx_hash TEXT NOT NULL,
  log_index INTEGER NOT NULL,
  effect TEXT NOT NULL,
  usd_cents NUMERIC(78, 0) NOT NULL,
  from_address TEXT,
  to_address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (chain, tx_hash, log_index)
);

CREATE INDEX idx_trade_escrow_transfers_trade ON trade_escrow_transfers (trade_id);

-- One open release or refund proposal per milestone. A confirmed log is not
-- part of this index; the transfer table is what counts that log once.
CREATE UNIQUE INDEX uq_open_trade_settlement_milestone
  ON safe_proposals (trade_id, milestone_id)
  WHERE milestone_id IS NOT NULL
    AND kind IN ('release', 'refund')
    AND status IN ('proposed', 'signed', 'submitted', 'pending_reconciliation');

ALTER TABLE safe_proposals
  ADD COLUMN settlement_tx_hash TEXT,
  ADD COLUMN settlement_log_index INTEGER;

COMMENT ON TABLE trade_escrow_transfers IS
  'Escrow funding, release, and refund counted once per chain transaction log. effect unmatched means the log was seen and did not change the trade balance.';
