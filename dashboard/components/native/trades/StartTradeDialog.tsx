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

import { DEFAULT_MILESTONES, parseUsdToCents, type TradeRole } from '@/lib/trades/model';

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
    milestoneTitles: string[];
  }) => string | null;
}) {
  const [role, setRole] = useState<TradeRole>('importer');
  const [counterparty, setCounterparty] = useState('');
  const [reference, setReference] = useState('');
  const [goods, setGoods] = useState('');
  const [amount, setAmount] = useState('');
  const [titles, setTitles] = useState<string[]>([...DEFAULT_MILESTONES]);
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
    setTitles([...DEFAULT_MILESTONES]);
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
    if (titles.every((title) => title.trim() === '')) {
      setError('Add at least one milestone.');
      return;
    }
    const id = onStart({
      reference,
      goods,
      amountCents: cents,
      yourRole: role,
      counterpartyName: counterparty,
      milestoneTitles: titles,
    });
    if (id) {
      onClose();
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Start a trade</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Typography color="text.secondary">
            You open an escrow with the other party. The milestones are fixed once the trade starts.
            Nothing is paid from this screen.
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
          <TextField
            label="Goods"
            value={goods}
            onChange={(event) => setGoods(event.target.value)}
            fullWidth
          />
          <TextField
            label="Amount"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            fullWidth
            slotProps={{
              input: {
                startAdornment: <InputAdornment position="start">USD</InputAdornment>,
              },
            }}
            helperText="Up to 2 decimal places."
          />
          <Stack spacing={1}>
            <Typography sx={{ fontWeight: 700 }}>Milestones</Typography>
            {titles.map((title, index) => (
              <Stack key={index} direction="row" spacing={1} alignItems="center">
                <TextField
                  value={title}
                  onChange={(event) => {
                    const next = [...titles];
                    next[index] = event.target.value;
                    setTitles(next);
                  }}
                  fullWidth
                  aria-label={`Milestone ${index + 1}`}
                />
                <IconButton
                  aria-label="Remove milestone"
                  onClick={() => setTitles(titles.filter((_, item) => item !== index))}
                  disabled={titles.length === 1}
                >
                  <Trash2 size={18} strokeWidth={1.5} />
                </IconButton>
              </Stack>
            ))}
            <Button
              variant="text"
              onClick={() => setTitles([...titles, ''])}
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
