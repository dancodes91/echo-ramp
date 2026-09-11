'use client';

import { Alert, Button, CircularProgress, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useState } from 'react';

import { usePlatform } from '@/components/platform/PlatformProvider';
import { isPrivyConfigured, useEchoPrivyWallet } from '@/lib/privy';
import {
  executePlatformWalletTransfer,
  quotePlatformWalletTransfer,
  synchronizePlatformPrivyWallet,
  type PlatformWalletAction,
} from '@/lib/platformApi';

const SOURCE_CHAIN = 'eip155:8453';
const CHAINS = [
  { id: 'eip155:8453', label: 'Base' },
  { id: 'eip155:1', label: 'Ethereum' },
  { id: 'eip155:137', label: 'Polygon' },
] as const;

function isValidAmount(value: string) {
  return /^\d+(\.\d{1,6})?$/.test(value.trim()) && Number(value) > 0;
}

export function PrivyTransferPanel() {
  const privy = useEchoPrivyWallet();
  const { token, activeAccount, canMoveMoney } = usePlatform();
  const [amount, setAmount] = useState('10.00');
  const [toAddress, setToAddress] = useState('');
  const [destinationChain, setDestinationChain] = useState<(typeof CHAINS)[number]['id']>('eip155:1');
  const [quote, setQuote] = useState<PlatformWalletAction | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  if (!isPrivyConfigured()) {
    return <Alert severity="info">Set NEXT_PUBLIC_PRIVY_APP_ID to send from this wallet.</Alert>;
  }

  const onQuote = async () => {
    if (!token || !activeAccount || !isValidAmount(amount) || !toAddress.startsWith('0x')) {
      return;
    }
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await synchronizePlatformPrivyWallet(token, activeAccount.account_id);
      const next = await quotePlatformWalletTransfer(token, activeAccount.account_id, {
        amount: amount.trim(),
        asset: 'USDC',
        to_address: toAddress.trim(),
        destination_chain: destinationChain,
        slippage_bps: 50,
      });
      setQuote(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Quote failed');
    } finally {
      setBusy(false);
    }
  };

  const onSend = async () => {
    if (!token || !activeAccount) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const userToken = await privy.getAccessToken();
      if (!userToken) {
        throw new Error('Sign in with Privy to authorise this transfer');
      }
      const isCrossChain = destinationChain !== SOURCE_CHAIN;
      if (isCrossChain && !quote) {
        throw new Error('Quote this bridge before sending. Cross-chain transfers need a fresh estimate.');
      }
      const action = await executePlatformWalletTransfer(token, activeAccount.account_id, {
        user_token: userToken,
        idempotency_key: crypto.randomUUID(),
        ...(isCrossChain && quote
          ? { quote_id: quote.id }
          : { amount: amount.trim(), asset: 'USDC', to_address: toAddress.trim() }),
      });
      setDone(`Transfer ${action.status}.`);
      setQuote(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Transfer failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack spacing={2}>
      <Typography color="text.secondary" sx={{ fontSize: '0.9rem' }}>
        Send USDC from your Privy wallet. Cross-chain routes use Privy&apos;s transfer quote so you
        see the estimated output before you confirm.
      </Typography>
      <TextField label="Destination address" value={toAddress} onChange={(event) => setToAddress(event.target.value)} />
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
        <TextField label="Amount (USDC)" value={amount} onChange={(event) => setAmount(event.target.value)} />
        <TextField
          select
          label="Destination chain"
          value={destinationChain}
          onChange={(event) => setDestinationChain(event.target.value as typeof destinationChain)}
          sx={{ minWidth: 160 }}
        >
          {CHAINS.map((chain) => (
            <MenuItem key={chain.id} value={chain.id}>{chain.label}</MenuItem>
          ))}
        </TextField>
      </Stack>
      {quote ? (
        <Alert severity="info">
          Recipient receives about {quote.target_amount} {quote.target_asset} on {quote.target_chain}.
        </Alert>
      ) : null}
      {error ? <Alert severity="error">{error}</Alert> : null}
      {done ? <Alert severity="success">{done}</Alert> : null}
      <Stack direction="row" spacing={1}>
        <Button
          variant="outlined"
          onClick={() => void onQuote()}
          disabled={busy || !canMoveMoney || destinationChain === SOURCE_CHAIN}
        >
          {busy ? <CircularProgress size={18} /> : 'Quote bridge'}
        </Button>
        <Button
          variant="contained"
          onClick={() => void onSend()}
          disabled={busy || !canMoveMoney || (destinationChain !== SOURCE_CHAIN && !quote)}
        >
          Send
        </Button>
      </Stack>
    </Stack>
  );
}
