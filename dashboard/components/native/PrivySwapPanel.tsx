'use client';

import { Alert, Button, CircularProgress, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useState } from 'react';

import { Callout } from '@/components/native/Callout';
import { usePlatform } from '@/components/platform/PlatformProvider';
import { AmountField } from '@/components/system/AmountField';
import { ConfirmMoneyDialog } from '@/components/system/ConfirmMoneyDialog';
import { NotConfiguredState } from '@/components/system/NotConfiguredState';
import { ReceiptCard } from '@/components/system/ReceiptCard';
import { isValidAmount } from '@/lib/forms/amount';
import { explorerTxUrl } from '@/lib/explorer';
import { isPrivyConfigured, useEchoPrivyWallet } from '@/lib/privy';
import {
  executePlatformSwap,
  quotePlatformSwap,
  synchronizePlatformPrivyWallet,
  type PlatformWalletAction,
} from '@/lib/platformApi';

const ASSETS = ['USDC', 'USDT', 'ETH'] as const;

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
  const [done, setDone] = useState<PlatformWalletAction | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  if (!isPrivyConfigured()) {
    return (
      <NotConfiguredState
        title="Swap is not available"
        description="Wallet swap is not enabled in this environment."
      />
    );
  }

  const onQuote = async () => {
    if (!token || !activeAccount || fromAsset === toAsset || !isValidAmount(amount)) {
      return;
    }
    if (!/^\d+$/.test(slippageBps.trim())) {
      setError('Slippage must be an integer number of basis points');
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
        slippage_bps: Number.parseInt(slippageBps.trim(), 10),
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
      setDone(action);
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
        Swap inside your own Privy wallet. Rheza does not hold the tokens. Slippage is required —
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
        <AmountField label="Amount" value={amount} onChange={setAmount} />
        <TextField
          label="Slippage (bps)"
          value={slippageBps}
          onChange={(event) => setSlippageBps(event.target.value)}
          helperText="Integer basis points. 50 = 0.5%"
        />
      </Stack>
      {quote ? (
        <Callout tone="info" title="Quote">
          Receive about {quote.target_amount} {quote.target_asset}. Quote expires{' '}
          {quote.expires_at ? new Date(quote.expires_at).toLocaleTimeString() : 'soon'}.
        </Callout>
      ) : null}
      {error ? <Alert severity="error">{error}</Alert> : null}
      {done ? (
        <ReceiptCard
          title="Swap submitted"
          status={done.status}
          rows={[
            { label: 'From', value: `${done.amount ?? ''} ${done.asset ?? ''}` },
            { label: 'To', value: `${done.target_amount ?? ''} ${done.target_asset ?? ''}` },
            { label: 'Chain', value: done.chain ?? '' },
            { label: 'Tx hash', value: done.tx_hash ?? '', copy: true },
          ]}
          explorerUrl={explorerTxUrl(done.chain, done.tx_hash)}
        />
      ) : null}
      <Stack direction="row" spacing={1}>
        <Button variant="outlined" onClick={() => void onQuote()} disabled={busy || !canMoveMoney || fromAsset === toAsset}>
          {busy ? <CircularProgress size={18} /> : 'Get quote'}
        </Button>
        <Button variant="contained" onClick={() => setConfirmOpen(true)} disabled={busy || !quote || !canMoveMoney}>
          Swap
        </Button>
      </Stack>
      <ConfirmMoneyDialog
        open={confirmOpen}
        busy={busy}
        confirmLabel="Swap"
        rows={[
          { label: 'From', value: `${amount} ${fromAsset}` },
          { label: 'To', value: `${quote?.target_amount ?? '—'} ${toAsset}` },
          { label: 'Slippage', value: `${slippageBps} bps` },
        ]}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => {
          setConfirmOpen(false);
          void onExecute();
        }}
      />
    </Stack>
  );
}
