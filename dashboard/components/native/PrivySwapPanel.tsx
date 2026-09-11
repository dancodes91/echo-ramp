'use client';

import { Alert, Button, CircularProgress, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useState } from 'react';

import { usePlatform } from '@/components/platform/PlatformProvider';
import { isPrivyConfigured, useEchoPrivyWallet } from '@/lib/privy';
import {
  executePlatformSwap,
  quotePlatformSwap,
  synchronizePlatformPrivyWallet,
  type PlatformWalletAction,
} from '@/lib/platformApi';

const ASSETS = ['USDC', 'USDT', 'ETH'] as const;

function isValidAmount(value: string) {
  return /^\d+(\.\d{1,18})?$/.test(value.trim()) && Number(value) > 0;
}

export function PrivySwapPanel() {
  const privy = useEchoPrivyWallet();
  const { token, activeAccount, canMoveMoney } = usePlatform();
  const [fromAsset, setFromAsset] = useState<(typeof ASSETS)[number]>('ETH');
  const [toAsset, setToAsset] = useState<(typeof ASSETS)[number]>('USDC');
  const [amount, setAmount] = useState('1');
  const [slippageBps, setSlippageBps] = useState('50');
  const [quote, setQuote] = useState<PlatformWalletAction | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  if (!isPrivyConfigured()) {
    return <Alert severity="info">Set NEXT_PUBLIC_PRIVY_APP_ID to swap from this wallet.</Alert>;
  }

  const onQuote = async () => {
    if (!token || !activeAccount || fromAsset === toAsset || !isValidAmount(amount)) {
      return;
    }
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await synchronizePlatformPrivyWallet(token, activeAccount.account_id);
      const next = await quotePlatformSwap(token, activeAccount.account_id, {
        from_asset: fromAsset,
        to_asset: toAsset,
        amount: amount.trim(),
        slippage_bps: Number(slippageBps),
      });
      setQuote(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Quote failed');
    } finally {
      setBusy(false);
    }
  };

  const onExecute = async () => {
    if (!token || !activeAccount || !quote) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const userToken = await privy.getAccessToken();
      if (!userToken) {
        throw new Error('Sign in with Privy to authorise this swap');
      }
      const action = await executePlatformSwap(token, activeAccount.account_id, {
        quote_id: quote.id,
        user_token: userToken,
        idempotency_key: crypto.randomUUID(),
      });
      setDone(`Swap ${action.status}. ${action.target_amount ?? ''} ${action.target_asset ?? ''}`.trim());
      setQuote(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Swap failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack spacing={2}>
      <Typography color="text.secondary" sx={{ fontSize: '0.9rem' }}>
        Swap inside your own Privy wallet. Echo does not hold the tokens. Slippage is required —
        there is no hidden default.
      </Typography>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
        <TextField select label="From" value={fromAsset} onChange={(event) => setFromAsset(event.target.value as typeof fromAsset)} sx={{ minWidth: 120 }}>
          {ASSETS.map((asset) => (
            <MenuItem key={asset} value={asset}>{asset}</MenuItem>
          ))}
        </TextField>
        <TextField select label="To" value={toAsset} onChange={(event) => setToAsset(event.target.value as typeof toAsset)} sx={{ minWidth: 120 }}>
          {ASSETS.map((asset) => (
            <MenuItem key={asset} value={asset}>{asset}</MenuItem>
          ))}
        </TextField>
        <TextField label="Amount" value={amount} onChange={(event) => setAmount(event.target.value)} />
        <TextField
          label="Slippage (bps)"
          value={slippageBps}
          onChange={(event) => setSlippageBps(event.target.value)}
          helperText="50 = 0.5%"
        />
      </Stack>
      {quote ? (
        <Alert severity="info">
          Receive about {quote.target_amount} {quote.target_asset}. Quote expires{' '}
          {quote.expires_at ? new Date(quote.expires_at).toLocaleTimeString() : 'soon'}.
        </Alert>
      ) : null}
      {error ? <Alert severity="error">{error}</Alert> : null}
      {done ? <Alert severity="success">{done}</Alert> : null}
      <Stack direction="row" spacing={1}>
        <Button variant="outlined" onClick={() => void onQuote()} disabled={busy || !canMoveMoney || fromAsset === toAsset}>
          {busy ? <CircularProgress size={18} /> : 'Get quote'}
        </Button>
        <Button variant="contained" onClick={() => void onExecute()} disabled={busy || !quote || !canMoveMoney}>
          Swap
        </Button>
      </Stack>
    </Stack>
  );
}
