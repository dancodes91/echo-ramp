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
import { useState } from 'react';

import { ConfirmMoneyDialog } from '@/components/system/ConfirmMoneyDialog';
import { formatDue } from '@/lib/finance/display';
import {
  PHASE_LABEL,
  SAMPLE_DRAW_FEE_BPS,
  SAMPLE_PAYABLE_FEE_BPS,
  addCents,
  formatSamplePercent,
  payableFeeCents,
  sampleFeeCents,
  type DealPhase,
  type LedgerView,
} from '@/lib/finance/model';
import { formatUsdFromCents, parseUsdToCents } from '@/lib/trades/model';

function defaultDue(): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + 60);
  return date.toISOString().slice(0, 10);
}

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
  onDraw: (input: { ledgerId: string; phase: DealPhase; advanceCents: string; dueOn: string }) => string | null;
  onApprove: (input: { supplierName: string; reference: string; invoiceCents: string; dueOn: string }) => string | null;
}) {
  const [ledgerId, setLedgerId] = useState(ledgers[0]?.id ?? '');
  const [phase, setPhase] = useState<DealPhase>('receivable');
  const [amount, setAmount] = useState('');
  const [dueOn, setDueOn] = useState(defaultDue);
  const [supplierName, setSupplierName] = useState('');
  const [reference, setReference] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<{ cents: string; feeCents: string } | null>(null);

  const cents = parseUsdToCents(amount);
  const feeBps = mode === 'supplier' ? SAMPLE_DRAW_FEE_BPS[phase] : SAMPLE_PAYABLE_FEE_BPS;
  const feeCents = cents ? (mode === 'supplier' ? sampleFeeCents(cents, phase) : payableFeeCents(cents)) : null;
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
    if (mode === 'supplier' && !ledgerId) {
      setError('Choose a buyer.');
      return;
    }
    if (mode === 'buyer' && (!supplierName.trim() || !reference.trim())) {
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
      mode === 'supplier'
        ? onDraw({ ledgerId, phase, advanceCents: pending.cents, dueOn })
        : onApprove({
            supplierName,
            reference,
            invoiceCents: pending.cents,
            dueOn,
          });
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
        <DialogTitle>{mode === 'supplier' ? 'Request finance' : 'Approve an invoice'}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <Typography color="text.secondary" sx={{ fontSize: '0.875rem' }}>
              {mode === 'supplier'
                ? 'One facility for this buyer. Before shipment is working capital. After shipment it sits against their invoices. The fee shown is a sample. Nothing is paid from this screen.'
                : 'You will pay this invoice at maturity. A sample fee is added to the amount due. Nothing is paid from this screen.'}
            </Typography>
            {mode === 'supplier' ? (
              <>
                <TextField
                  select
                  label="Buyer"
                  value={ledgerId}
                  onChange={(event) => setLedgerId(event.target.value)}
                >
                  {ledgers.map((ledger) => (
                    <MenuItem key={ledger.id} value={ledger.id}>
                      {ledger.buyerName}
                    </MenuItem>
                  ))}
                </TextField>
                <TextField
                  select
                  label="When"
                  value={phase}
                  onChange={(event) => setPhase(event.target.value as DealPhase)}
                  helperText={`Sample fee ${formatSamplePercent(SAMPLE_DRAW_FEE_BPS[phase])}. Before shipment costs more.`}
                >
                  <MenuItem value="pre_shipment">{PHASE_LABEL.pre_shipment}</MenuItem>
                  <MenuItem value="receivable">{PHASE_LABEL.receivable}</MenuItem>
                </TextField>
              </>
            ) : (
              <>
                <TextField
                  label="Supplier"
                  value={supplierName}
                  onChange={(event) => setSupplierName(event.target.value)}
                />
                <TextField
                  label="Invoice reference"
                  value={reference}
                  onChange={(event) => setReference(event.target.value)}
                />
              </>
            )}
            <TextField
              label="Amount"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              slotProps={{ input: { startAdornment: <InputAdornment position="start">USD</InputAdornment> } }}
              helperText={
                feeCents
                  ? `Sample fee ${formatSamplePercent(feeBps)} · USD ${formatUsdFromCents(feeCents)}`
                  : 'Up to 2 decimal places.'
              }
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
        title={mode === 'supplier' ? 'Request this draw' : 'Approve this invoice'}
        description="This saves a sample on this browser. Nothing is paid."
        confirmLabel={mode === 'supplier' ? 'Request' : 'Approve'}
        rows={
          pending
            ? mode === 'supplier'
              ? [
                  { label: 'Buyer', value: buyerName },
                  { label: 'When', value: PHASE_LABEL[phase] },
                  { label: 'Amount', value: `USD ${formatUsdFromCents(pending.cents)}` },
                  { label: 'Sample fee', value: `USD ${formatUsdFromCents(pending.feeCents)}` },
                  { label: 'Due', value: formatDue(dueOn) },
                ]
              : [
                  { label: 'Supplier', value: supplierName.trim() },
                  { label: 'Invoice', value: reference.trim() },
                  { label: 'Invoice amount', value: `USD ${formatUsdFromCents(pending.cents)}` },
                  { label: 'Sample fee', value: `USD ${formatUsdFromCents(pending.feeCents)}` },
                  {
                    label: 'Amount due',
                    value: `USD ${formatUsdFromCents(addCents(pending.cents, pending.feeCents))}`,
                  },
                ]
            : []
        }
        onClose={() => setPending(null)}
        onConfirm={confirm}
      />
    </>
  );
}
