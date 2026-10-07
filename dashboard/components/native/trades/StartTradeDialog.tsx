'use client';

import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  InputAdornment,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import { Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';

import {
  DEFAULT_MILESTONES,
  formatUsdFromCents,
  parseUsdToCents,
  splitEvenCents,
  sumCents,
  type TradeRole,
} from '@/lib/trades/model';

type MilestoneRow = {
  title: string;
  amount: string;
};

function fieldFromCents(cents: string): string {
  return formatUsdFromCents(cents).replace(/,/g, '');
}

function localDay(offsetDays: number): string {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function withSplit(rows: MilestoneRow[], total: string): MilestoneRow[] {
  const cents = parseUsdToCents(total);
  if (!cents || rows.length === 0) {
    return rows.map((row) => ({ ...row, amount: '' }));
  }
  const split = splitEvenCents(cents, rows.length);
  return rows.map((row, index) => ({
    ...row,
    amount: fieldFromCents(split[index] ?? '0'),
  }));
}

export function StartTradeDialog({
  open,
  onClose,
  onStart,
}: {
  open: boolean;
  onClose: () => void;
  onStart: (input: {
    reference: string;
    goods: string;
    amountCents: string;
    yourRole: TradeRole;
    counterpartyName: string;
    reviewerName: string;
    fundingDeadline: string;
    performanceDeadline: string;
    milestones: { title: string; amountCents: string }[];
  }) => string | null;
}) {
  const [role, setRole] = useState<TradeRole>('importer');
  const [counterparty, setCounterparty] = useState('');
  const [reference, setReference] = useState('');
  const [goods, setGoods] = useState('');
  const [amount, setAmount] = useState('');
  const [reviewer, setReviewer] = useState('');
  const [fundingDate, setFundingDate] = useState('');
  const [performanceDate, setPerformanceDate] = useState('');
  const [rows, setRows] = useState<MilestoneRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    setRole('importer');
    setCounterparty('');
    setReference('');
    setGoods('');
    setAmount('');
    setReviewer('');
    setFundingDate(localDay(14));
    setPerformanceDate(localDay(60));
    setRows(DEFAULT_MILESTONES.map((title) => ({ title, amount: '' })));
    setError(null);
  }, [open]);

  const submit = () => {
    const cents = parseUsdToCents(amount);
    if (!counterparty.trim()) {
      setError("Enter the other party's name.");
      return;
    }
    if (!reference.trim()) {
      setError('Enter a reference.');
      return;
    }
    if (!goods.trim()) {
      setError('Enter what is being shipped.');
      return;
    }
    if (!cents) {
      setError('Enter an amount in USD, with up to 2 decimal places.');
      return;
    }
    if (!reviewer.trim()) {
      setError('Enter the reviewer.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fundingDate) || !/^\d{4}-\d{2}-\d{2}$/.test(performanceDate)) {
      setError('Enter the funding date and the performance date.');
      return;
    }
    const milestones = rows
      .map((row) => ({
        title: row.title,
        amountCents: parseUsdToCents(row.amount),
      }))
      .filter((row) => row.title.trim() !== '');
    if (milestones.length === 0 || milestones.some((row) => !row.amountCents)) {
      setError('Enter a title and an amount for each milestone.');
      return;
    }
    if (sumCents(milestones.map((row) => row.amountCents ?? '0')) !== cents) {
      setError('Milestone amounts must add up to the trade amount.');
      return;
    }
    const id = onStart({
      reference,
      goods,
      amountCents: cents,
      yourRole: role,
      counterpartyName: counterparty,
      reviewerName: reviewer,
      fundingDeadline: fundingDate,
      performanceDeadline: performanceDate,
      milestones: milestones.map((row) => ({
        title: row.title,
        amountCents: row.amountCents ?? '',
      })),
    });
    if (id) {
      onClose();
    } else {
      setError('Could not start the trade.');
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Start a trade</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Typography color="text.secondary">
            You open an escrow with the other party. The importer funds it, and the exporter is paid. The milestones
            are fixed once the trade starts. Nothing is paid from this screen.
          </Typography>
          <ToggleButtonGroup
            exclusive
            value={role}
            onChange={(_, value: TradeRole | null) => {
              if (value) {
                setRole(value);
              }
            }}
            fullWidth
            size="small"
          >
            <ToggleButton value="importer">Importer</ToggleButton>
            <ToggleButton value="exporter">Exporter</ToggleButton>
          </ToggleButtonGroup>
          <TextField
            label="Other party"
            value={counterparty}
            onChange={(event) => setCounterparty(event.target.value)}
            fullWidth
          />
          <TextField
            label="Reference"
            value={reference}
            onChange={(event) => setReference(event.target.value)}
            fullWidth
          />
          <TextField label="Goods" value={goods} onChange={(event) => setGoods(event.target.value)} fullWidth />
          <TextField
            label="Amount"
            value={amount}
            onChange={(event) => {
              const next = event.target.value;
              setAmount(next);
              setRows((current) => withSplit(current, next));
            }}
            fullWidth
            slotProps={{
              input: {
                startAdornment: <InputAdornment position="start">USD</InputAdornment>,
              },
            }}
            helperText="Up to 2 decimal places. Milestone amounts follow this total."
          />
          <TextField
            label="Reviewer"
            value={reviewer}
            onChange={(event) => setReviewer(event.target.value)}
            fullWidth
            helperText="Named on the trade. They do not sign in here."
          />
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              label="Funding date"
              type="date"
              value={fundingDate}
              onChange={(event) => setFundingDate(event.target.value)}
              fullWidth
              slotProps={{ inputLabel: { shrink: true } }}
            />
            <TextField
              label="Performance date"
              type="date"
              value={performanceDate}
              onChange={(event) => setPerformanceDate(event.target.value)}
              fullWidth
              slotProps={{ inputLabel: { shrink: true } }}
            />
          </Stack>
          <Stack spacing={1}>
            <Typography sx={{ fontWeight: 700 }}>Milestones</Typography>
            {rows.map((row, index) => (
              <Stack key={index} direction="row" spacing={1} alignItems="center">
                <TextField
                  value={row.title}
                  onChange={(event) => {
                    const next = [...rows];
                    const current = next[index];
                    if (!current) {
                      return;
                    }
                    next[index] = { ...current, title: event.target.value };
                    setRows(next);
                  }}
                  fullWidth
                  aria-label={`Milestone ${index + 1}`}
                />
                <TextField
                  value={row.amount}
                  onChange={(event) => {
                    const next = [...rows];
                    const current = next[index];
                    if (!current) {
                      return;
                    }
                    next[index] = { ...current, amount: event.target.value };
                    setRows(next);
                  }}
                  sx={{ width: 140, flexShrink: 0 }}
                  aria-label={`Milestone ${index + 1} amount`}
                  slotProps={{
                    input: {
                      startAdornment: <InputAdornment position="start">USD</InputAdornment>,
                    },
                  }}
                />
                <IconButton
                  aria-label="Remove milestone"
                  onClick={() => setRows(withSplit(rows.filter((_, item) => item !== index), amount))}
                  disabled={rows.length === 1}
                >
                  <Trash2 size={18} strokeWidth={1.5} />
                </IconButton>
              </Stack>
            ))}
            <Button
              variant="text"
              onClick={() => setRows(withSplit([...rows, { title: '', amount: '' }], amount))}
              sx={{ alignSelf: 'flex-start' }}
            >
              Add milestone
            </Button>
          </Stack>
          {error ? <Typography color="error">{error}</Typography> : null}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <Button variant="outlined" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="contained" onClick={submit}>
          Start trade
        </Button>
      </DialogActions>
    </Dialog>
  );
}
