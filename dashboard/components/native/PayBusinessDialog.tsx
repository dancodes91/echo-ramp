'use client';

import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useEffect, useState } from 'react';

import type { BusinessCounterparty, BusinessPaymentRecord, BusinessWallet } from '@/lib/platformApi';

const AMOUNT = /^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/;

function toCents(amount: string): bigint | null {
  if (!AMOUNT.test(amount)) {
    return null;
  }
  const [whole, fraction = ''] = amount.split('.');
  return BigInt(`${whole}${fraction.padEnd(2, '0')}`.replace(/^0+(?=\d)/, '') || '0');
}

type Step = 'details' | 'confirm' | 'result';

export function PayBusinessDialog({
  open,
  onClose,
  wallets,
  counterparties,
  busy,
  error,
  result,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  wallets: readonly BusinessWallet[];
  counterparties: readonly BusinessCounterparty[];
  busy: boolean;
  error: string | null;
  result: BusinessPaymentRecord | null;
  onSubmit: (input: {
    recipient_account_id: string;
    sender_wallet_ref?: string;
    amount: string;
    description: string;
  }) => void;
}) {
  const [step, setStep] = useState<Step>('details');
  const [counterpartyId, setCounterpartyId] = useState('');
  const [walletRef, setWalletRef] = useState('');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');

  useEffect(() => {
    if (!open) {
      return;
    }
    setStep('details');
    setCounterpartyId('');
    setWalletRef('');
    setAmount('');
    setDescription('');
  }, [open]);

  useEffect(() => {
    if (counterpartyId === '' && counterparties[0]) {
      setCounterpartyId(counterparties[0].account_id);
    }
  }, [counterpartyId, counterparties]);

  useEffect(() => {
    if (walletRef === '' && wallets[0]) {
      setWalletRef(wallets[0].ref);
    }
  }, [walletRef, wallets]);

  useEffect(() => {
    if (result) {
      setStep('result');
    }
  }, [result]);

  const wallet = wallets.find((item) => item.ref === walletRef) ?? wallets[0] ?? null;
  const counterparty = counterparties.find((item) => item.account_id === counterpartyId) ?? null;
  const cents = toCents(amount.trim());
  const available = wallet ? BigInt(wallet.available_cents) : 0n;
  const amountOk = cents !== null && cents > 0n && cents <= available;
  const canContinue = Boolean(counterparty && wallet && amountOk);

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} maxWidth="xs" fullWidth>
      <DialogTitle>{step === 'result' ? 'Payment sent' : 'Pay a business'}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {error ? <Alert severity="error">{error}</Alert> : null}
          {step === 'details' ? (
            <>
              {counterparties.length === 0 ? (
                <Alert severity="info">The other business has to be linked before a payment can be sent.</Alert>
              ) : (
                <TextField
                  select
                  label="To"
                  value={counterpartyId}
                  onChange={(event) => setCounterpartyId(event.target.value)}
                >
                  {counterparties.map((item) => (
                    <MenuItem key={item.account_id} value={item.account_id}>
                      {item.business_name ?? item.display_name}
                    </MenuItem>
                  ))}
                </TextField>
              )}
              {wallets.length > 1 ? (
                <TextField select label="From" value={walletRef} onChange={(event) => setWalletRef(event.target.value)}>
                  {wallets.map((item) => (
                    <MenuItem key={item.ref} value={item.ref}>
                      {item.nickname ?? 'USD wallet'} · {item.available} USD
                    </MenuItem>
                  ))}
                </TextField>
              ) : null}
              <TextField
                label="Amount"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                helperText={wallet ? `${wallet.available} USD available` : 'No USD wallet'}
              />
              <TextField
                label="Description"
                value={description}
                onChange={(event) => setDescription(event.target.value.slice(0, 140))}
              />
            </>
          ) : null}
          {step === 'confirm' && counterparty && wallet ? (
            <Stack spacing={0.75}>
              <Typography>Send {amount.trim()} USD to {counterparty.business_name ?? counterparty.display_name}.</Typography>
              <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
                From {wallet.nickname ?? 'USD wallet'}
                {description.trim() ? ` · ${description.trim()}` : ''}
              </Typography>
            </Stack>
          ) : null}
          {step === 'result' && result ? (
            <Stack spacing={0.75}>
              <Typography>
                {result.amount} USD · {result.status}
              </Typography>
              <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
                {result.counterparty_name ?? 'Business'}
                {result.description ? ` · ${result.description}` : ''}
              </Typography>
            </Stack>
          ) : null}
        </Stack>
      </DialogContent>
      <DialogActions>
        {step === 'result' ? (
          <Button variant="contained" onClick={onClose}>
            Done
          </Button>
        ) : (
          <>
            <Button onClick={step === 'confirm' ? () => setStep('details') : onClose} disabled={busy}>
              {step === 'confirm' ? 'Back' : 'Cancel'}
            </Button>
            {step === 'details' ? (
              <Button variant="contained" disabled={!canContinue} onClick={() => setStep('confirm')}>
                Continue
              </Button>
            ) : (
              <Button
                variant="contained"
                disabled={busy || !counterparty || !wallet}
                onClick={() => {
                  if (!counterparty || !wallet) {
                    return;
                  }
                  onSubmit({
                    recipient_account_id: counterparty.account_id,
                    sender_wallet_ref: wallet.ref,
                    amount: amount.trim(),
                    description: description.trim(),
                  });
                }}
              >
                {busy ? 'Sending' : 'Confirm'}
              </Button>
            )}
          </>
        )}
      </DialogActions>
    </Dialog>
  );
}
