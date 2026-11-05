-- An unmatched or excess transfer stays on the ledger so it can be reconciled.
-- It does not increase funding or reduce the escrow balance.
-- A manually entered N3XT amount is unverified. It is not a provider payment.

ALTER TABLE trade_escrow_transfers
  ADD COLUMN reconciliation_required BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN trade_escrow_transfers.reconciliation_required IS
  'True when the log was seen and must be reconciled. The row does not change confirmed funding or a milestone.';

UPDATE trade_ramp_records
SET status = 'unverified'
WHERE status = 'recorded';

COMMENT ON TABLE trade_ramp_records IS
  'Manually entered N3XT USD amounts. status unverified means Rheza stored the amount and did not receive a confirmed provider payment. The row does not fund escrow.';
