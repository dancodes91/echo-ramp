'use client';

import {
  Button,
  Drawer,
  InputAdornment,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useEffect, useState } from 'react';

import { ConfirmMoneyDialog } from '@/components/system/ConfirmMoneyDialog';
import { formatWhen } from '@/lib/trades/display';
import {
  formatUsdFromCents,
  isTenorDays,
  parseUsdToCents,
  TENOR_DAYS,
  type TenorDays,
  type TradeView,
} from '@/lib/trades/model';

export function FinanceDrawer({
  open,
  view,
  onClose,
  onRequestBridge,
  onRequestFactoring,
  onFundFromBook,
  onTakeEarlyPayment,
}: {
  open: boolean;
  view: TradeView;
  onClose: () => void;
  onRequestBridge: (amountCents: string, tenorDays: TenorDays) => string | null;
  onRequestFactoring: (invoiceAmountCents: string, advanceAmountCents: string) => string | null;
  onFundFromBook: () => void;
  onTakeEarlyPayment: (milestoneIds: string[]) => void;
}) {
  const [amount, setAmount] = useState('');
  const [tenor, setTenor] = useState<TenorDays>(60);
  const [invoice, setInvoice] = useState('');
  const [advance, setAdvance] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pendingBridge, setPendingBridge] = useState<{ amountCents: string; tenorDays: TenorDays } | null>(null);
  const [pendingFactoring, setPendingFactoring] = useState<{
    invoiceAmountCents: string;
    advanceAmountCents: string;
  } | null>(null);
  const [earlyIds, setEarlyIds] = useState<string[]>([]);

  useEffect(() => {
    if (!open) {
      return;
    }
    setAmount('');
    setTenor(60);
    setInvoice('');
    setAdvance('');
    setError(null);
    setPendingBridge(null);
    setPendingFactoring(null);
    setEarlyIds([]);
  }, [open, view.viewingAs]);

  const bridge = view.finance.kind === 'bridge' ? view.finance.request : null;
  const factoring = view.finance.kind === 'factoring' ? view.finance.request : null;

  return (
    <Drawer
      anchor="right"
      open={open}
      onClose={onClose}
      slotProps={{
        paper: { sx: { width: { xs: '100%', sm: 400 }, p: 2.5 } },
      }}
    >
      <Stack spacing={2}>
        <Typography variant="h6">Only you see this</Typography>
        <Typography color="text.secondary">
          {view.finance.kind === 'bridge'
            ? 'This stays on the importer side. The exporter does not see it. A later refund on a payment recorded here returns to this book.'
            : 'This stays on the exporter side. The importer does not see it.'}
        </Typography>
        {view.finance.kind === 'bridge' && view.finance.bookFunded ? (
          <Typography sx={{ fontSize: '0.875rem' }}>This locked payment is recorded against the finance book.</Typography>
        ) : null}
        {view.finance.kind === 'bridge' ? (
          <Button variant="contained" onClick={onFundFromBook} disabled={view.debtorSignedTermsAt == null || view.supplierSignedTermsAt == null}>
            Record that finance funded this
          </Button>
        ) : (
          <Stack spacing={1}>
            <Typography sx={{ fontSize: '0.875rem', fontWeight: 600 }}>Early payment</Typography>
            <Typography sx={{ fontSize: '0.8125rem', color: 'text.secondary' }}>
              After shipment evidence, chosen milestones pay out through this book.
            </Typography>
            {view.milestones
              .filter((milestone) => milestone.evidenceAt && (milestone.evidenceKind === 'bill_of_lading' || milestone.evidenceKind === 'shipment'))
              .map((milestone) => (
                <Button
                  key={milestone.id}
                  size="small"
                  variant={earlyIds.includes(milestone.id) ? 'contained' : 'outlined'}
                  onClick={() =>
                    setEarlyIds((current) =>
                      current.includes(milestone.id) ? current.filter((id) => id !== milestone.id) : [...current, milestone.id],
                    )
                  }
                >
                  {milestone.title}
                </Button>
              ))}
            <Button variant="contained" disabled={earlyIds.length === 0} onClick={() => onTakeEarlyPayment(earlyIds)}>
              Take early payment
            </Button>
          </Stack>
        )}
        <Typography color="text.secondary">The price is not set yet. Nothing is paid from this screen.</Typography>
        {view.finance.kind === 'bridge' && bridge ? (
          <Stack spacing={1}>
            <Row label="Status" value="Requested" />
            <Row label="Amount" value={`USD ${formatUsdFromCents(bridge.amountCents)}`} />
            <Row label="Tenor" value={`${bridge.tenorDays} days`} />
            <Row label="Requested" value={formatWhen(bridge.requestedAt)} />
          </Stack>
        ) : null}
        {view.finance.kind === 'factoring' && factoring ? (
          <Stack spacing={1}>
            <Row label="Status" value="Requested" />
            <Row label="Invoice" value={`USD ${formatUsdFromCents(factoring.invoiceAmountCents)}`} />
            <Row label="Advance" value={`USD ${formatUsdFromCents(factoring.advanceAmountCents)}`} />
            <Row label="Requested" value={formatWhen(factoring.requestedAt)} />
          </Stack>
        ) : null}
        {view.finance.kind === 'bridge' && !bridge ? (
          <Stack spacing={2}>
            <TextField
              label="Amount"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              fullWidth
              slotProps={{ input: { startAdornment: <InputAdornment position="start">USD</InputAdornment> } }}
            />
            <TextField
              select
              label="Tenor"
              value={tenor}
              onChange={(event) => {
                const next = Number(event.target.value);
                if (isTenorDays(next)) {
                  setTenor(next);
                }
              }}
              fullWidth
            >
              {TENOR_DAYS.map((days) => (
                <MenuItem key={days} value={days}>
                  {days} days
                </MenuItem>
              ))}
            </TextField>
            {error ? <Typography color="error">{error}</Typography> : null}
            <Button
              variant="contained"
              onClick={() => {
                const cents = parseUsdToCents(amount);
                if (!cents) {
                  setError('Enter an amount in USD, with up to 2 decimal places.');
                  return;
                }
                setError(null);
                setPendingBridge({ amountCents: cents, tenorDays: tenor });
              }}
            >
              Continue
            </Button>
          </Stack>
        ) : null}
        {view.finance.kind === 'factoring' && !factoring ? (
          <Stack spacing={2}>
            <TextField
              label="Invoice amount"
              value={invoice}
              onChange={(event) => setInvoice(event.target.value)}
              fullWidth
              slotProps={{ input: { startAdornment: <InputAdornment position="start">USD</InputAdornment> } }}
            />
            <TextField
              label="Advance amount"
              value={advance}
              onChange={(event) => setAdvance(event.target.value)}
              fullWidth
              slotProps={{ input: { startAdornment: <InputAdornment position="start">USD</InputAdornment> } }}
            />
            {error ? <Typography color="error">{error}</Typography> : null}
            <Button
              variant="contained"
              onClick={() => {
                const invoiceCents = parseUsdToCents(invoice);
                const advanceCents = parseUsdToCents(advance);
                if (!invoiceCents || !advanceCents) {
                  setError('Enter an amount in USD, with up to 2 decimal places.');
                  return;
                }
                setError(null);
                setPendingFactoring({
                  invoiceAmountCents: invoiceCents,
                  advanceAmountCents: advanceCents,
                });
              }}
            >
              Continue
            </Button>
          </Stack>
        ) : null}
        <Button variant="outlined" onClick={onClose}>
          Close
        </Button>
      </Stack>
      <ConfirmMoneyDialog
        open={pendingBridge != null}
        title="Request bridge finance"
        description="This request stays on your side of the trade. The price is not set yet. It does not move money."
        confirmLabel="Request finance"
        rows={
          pendingBridge
            ? [
                { label: 'Amount', value: `USD ${formatUsdFromCents(pendingBridge.amountCents)}` },
                { label: 'Tenor', value: `${pendingBridge.tenorDays} days` },
              ]
            : []
        }
        onClose={() => setPendingBridge(null)}
        onConfirm={() => {
          if (!pendingBridge) {
            return;
          }
          const failure = onRequestBridge(pendingBridge.amountCents, pendingBridge.tenorDays);
          setPendingBridge(null);
          setError(failure);
        }}
      />
      <ConfirmMoneyDialog
        open={pendingFactoring != null}
        title="Request invoice finance"
        description="This request stays on your side of the trade. The price is not set yet. It does not move money."
        confirmLabel="Request finance"
        rows={
          pendingFactoring
            ? [
                { label: 'Invoice', value: `USD ${formatUsdFromCents(pendingFactoring.invoiceAmountCents)}` },
                { label: 'Advance', value: `USD ${formatUsdFromCents(pendingFactoring.advanceAmountCents)}` },
              ]
            : []
        }
        onClose={() => setPendingFactoring(null)}
        onConfirm={() => {
          if (!pendingFactoring) {
            return;
          }
          const failure = onRequestFactoring(
            pendingFactoring.invoiceAmountCents,
            pendingFactoring.advanceAmountCents,
          );
          setPendingFactoring(null);
          setError(failure);
        }}
      />
    </Drawer>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <Stack direction="row" justifyContent="space-between" gap={2}>
      <Typography color="text.secondary">{label}</Typography>
      <Typography sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums', textAlign: 'right' }}>{value}</Typography>
    </Stack>
  );
}
