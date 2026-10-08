'use client';

import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  InputAdornment,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useEffect, useState } from 'react';

import { ConfirmMoneyDialog } from '@/components/system/ConfirmMoneyDialog';
import { formatDue } from '@/lib/finance/display';
import {
  PHASE_LABEL,
  addCents,
  payableFeeCents,
  sampleFeeFor,
  type DealPhase,
  type FinanceTenor,
  type LedgerView,
} from '@/lib/finance/model';
import { formatUsdFromCents, parseUsdToCents } from '@/lib/trades/model';

const TENORS: readonly FinanceTenor[] = [30, 60, 90, 180];

function defaultDue(): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + 60);
  return date.toISOString().slice(0, 10);
}

type Product = 'pre_shipment' | 'receivable' | 'debtor_early' | 'payable';

export function RequestFinanceDialog({
  open,
  mode,
  ledgers,
  onClose,
  onDraw,
  onApprove,
}: {
  open: boolean;
  mode: 'supplier' | 'buyer';
  ledgers: LedgerView[];
  onClose: () => void;
  onDraw: (input: { ledgerId: string; phase: DealPhase; advanceCents: string; dueOn: string; tenorDays?: FinanceTenor }) => string | null;
  onApprove: (input: { supplierName: string; reference: string; invoiceCents: string; dueOn: string }) => string | null;
}) {
  const [ledgerId, setLedgerId] = useState(ledgers[0]?.id ?? '');
  const [product, setProduct] = useState<Product>(mode === 'supplier' ? 'pre_shipment' : 'payable');
  const [tenor, setTenor] = useState<FinanceTenor>(60);
  const [amount, setAmount] = useState('');
  const [dueOn, setDueOn] = useState(defaultDue);
  const [supplierName, setSupplierName] = useState('');
  const [reference, setReference] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<{ cents: string; feeCents: string } | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    setProduct(mode === 'supplier' ? 'pre_shipment' : 'payable');
    setLedgerId(ledgers[0]?.id ?? '');
    setError(null);
    setPending(null);
  }, [open, mode]);

  const cents = parseUsdToCents(amount);
  const phase: DealPhase = product === 'payable' ? 'receivable' : product;
  const feeCents = cents
    ? product === 'payable'
      ? payableFeeCents(cents)
      : sampleFeeFor(cents, phase, tenor)
    : null;
  const buyerName = ledgers.find((ledger) => ledger.id === ledgerId)?.buyerName ?? '';

  function resetAndClose() {
    setPending(null);
    setError(null);
    onClose();
  }

  function review() {
    if (!cents || !feeCents) {
      setError('Enter an amount in dollars and cents.');
      return;
    }
    if (product !== 'payable' && !ledgerId) {
      setError('Choose a counterparty.');
      return;
    }
    if (product === 'payable' && (!supplierName.trim() || !reference.trim())) {
      setError('Enter the supplier and the invoice reference.');
      return;
    }
    setError(null);
    setPending({ cents, feeCents });
  }

  function confirm() {
    if (!pending) {
      return;
    }
    const failure =
      product === 'payable'
        ? onApprove({
            supplierName,
            reference,
            invoiceCents: pending.cents,
            dueOn,
          })
        : onDraw({ ledgerId, phase, advanceCents: pending.cents, dueOn, tenorDays: tenor });
    if (failure) {
      setPending(null);
      setError(failure);
      return;
    }
    setAmount('');
    setSupplierName('');
    setReference('');
    resetAndClose();
  }

  return (
    <>
      <Dialog open={open && pending == null} onClose={resetAndClose} maxWidth="xs" fullWidth>
        <DialogTitle>Start</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <Typography color="text.secondary" sx={{ fontSize: '0.875rem' }}>
              The fee shown is a sample for this tenor. Nothing is paid from this screen.
            </Typography>
            <TextField
              select
              label="Product"
              value={product}
              onChange={(event) => setProduct(event.target.value as Product)}
            >
              {mode === 'supplier' ? (
                [
                  <MenuItem key="pre_shipment" value="pre_shipment">
                    Before shipment
                  </MenuItem>,
                  <MenuItem key="receivable" value="receivable">
                    After shipment
                  </MenuItem>,
                ]
              ) : (
                [
                  <MenuItem key="payable" value="payable">
                    Pay a supplier
                  </MenuItem>,
                  <MenuItem key="debtor_early" value="debtor_early">
                    Pay a supplier early
                  </MenuItem>,
                ]
              )}
            </TextField>
            {product === 'payable' ? (
              <>
                <TextField label="Supplier" value={supplierName} onChange={(event) => setSupplierName(event.target.value)} />
                <TextField label="Invoice reference" value={reference} onChange={(event) => setReference(event.target.value)} />
              </>
            ) : (
              <TextField select label="Counterparty" value={ledgerId} onChange={(event) => setLedgerId(event.target.value)}>
                {ledgers.map((ledger) => (
                  <MenuItem key={ledger.id} value={ledger.id}>
                    {ledger.buyerName}
                  </MenuItem>
                ))}
              </TextField>
            )}
            {product !== 'payable' ? (
              <TextField
                select
                label="Tenor"
                value={tenor}
                onChange={(event) => setTenor(Number(event.target.value) as FinanceTenor)}
              >
                {TENORS.map((days) => (
                  <MenuItem key={days} value={days}>
                    {days} days
                  </MenuItem>
                ))}
              </TextField>
            ) : null}
            <TextField
              label="Amount"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              slotProps={{ input: { startAdornment: <InputAdornment position="start">USD</InputAdornment> } }}
              helperText={feeCents ? `Sample fee USD ${formatUsdFromCents(feeCents)}` : 'Up to 2 decimal places.'}
            />
            <TextField
              label="Due"
              type="date"
              value={dueOn}
              onChange={(event) => setDueOn(event.target.value)}
              slotProps={{ inputLabel: { shrink: true } }}
            />
            {error ? (
              <Typography color="error" sx={{ fontSize: '0.875rem' }}>
                {error}
              </Typography>
            ) : null}
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button variant="outlined" onClick={resetAndClose}>
            Cancel
          </Button>
          <Button variant="contained" onClick={review}>
            Review
          </Button>
        </DialogActions>
      </Dialog>
      <ConfirmMoneyDialog
        open={pending != null}
        title={product === 'payable' ? 'Approve this invoice' : 'Request this draw'}
        description="This saves a sample on this browser. Nothing is paid."
        confirmLabel={product === 'payable' ? 'Approve' : 'Request'}
        rows={
          pending
            ? product === 'payable'
              ? [
                  { label: 'Supplier', value: supplierName.trim() },
                  { label: 'Invoice', value: reference.trim() },
                  { label: 'Invoice amount', value: `USD ${formatUsdFromCents(pending.cents)}` },
                  { label: 'Sample fee', value: `USD ${formatUsdFromCents(pending.feeCents)}` },
                  { label: 'Amount due', value: `USD ${formatUsdFromCents(addCents(pending.cents, pending.feeCents))}` },
                ]
              : [
                  { label: 'Counterparty', value: buyerName },
                  { label: 'Product', value: PHASE_LABEL[phase] },
                  { label: 'Amount', value: `USD ${formatUsdFromCents(pending.cents)}` },
                  { label: 'Sample fee', value: `USD ${formatUsdFromCents(pending.feeCents)}` },
                  { label: 'Due', value: formatDue(dueOn) },
                ]
            : []
        }
        onClose={() => setPending(null)}
        onConfirm={confirm}
      />
    </>
  );
}
