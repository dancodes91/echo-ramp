'use client';

import { Alert, Button, CircularProgress, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useEffect, useState } from 'react';

import { Callout } from '@/components/native/Callout';
import { usePlatform } from '@/components/platform/PlatformProvider';
import { AmountField } from '@/components/system/AmountField';
import { ConfirmMoneyDialog } from '@/components/system/ConfirmMoneyDialog';
import { NotConfiguredState } from '@/components/system/NotConfiguredState';
import { ReceiptCard } from '@/components/system/ReceiptCard';
import { explorerTxUrl } from '@/lib/explorer';
import { isValidAmount } from '@/lib/forms/amount';
import { readLastUsed, writeLastUsed } from '@/lib/lastUsed';
import { isPrivyConfigured, useEchoPrivyWallet } from '@/lib/privy';
import {
  executePlatformWalletTransfer,
  quotePlatformWalletTransfer,
  synchronizePlatformPrivyWallet,
  type PlatformWalletAction,
} from '@/lib/platformApi';
import { capabilityDecision, firstDenialMessage } from '@/lib/account-capabilities';

const SOURCE_CHAIN = 'eip155:8453';
const CHAINS = [
  { id: 'eip155:8453', label: 'Base' },
  { id: 'eip155:1', label: 'Ethereum' },
  { id: 'eip155:137', label: 'Polygon' },
] as const;

export function PrivyTransferPanel() {
  const privy = useEchoPrivyWallet();
  const { token, activeAccount, capabilities } = usePlatform();
  const walletDecision = capabilityDecision(capabilities, 'wallet.transfer');
  const canTransfer = walletDecision.allowed;
  const [amount, setAmount] = useState('10.00');
  const [toAddress, setToAddress] = useState('');
  const [destinationChain, setDestinationChain] = useState<(typeof CHAINS)[number]['id']>('eip155:1');
  const [quote, setQuote] = useState<PlatformWalletAction | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<PlatformWalletAction | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [recent, setRecent] = useState<string[]>([]);
  const [hydrated, setHydrated] = useState(false);

  const accountId = activeAccount?.account_id ?? null;

  useEffect(() => {
    if (!accountId) {
      return;
    }
    const saved = readLastUsed(accountId, 'move', { toAddress: '', amount: '10.00', recent: '' });
    if (saved.toAddress) {
      setToAddress(saved.toAddress);
    }
    if (saved.amount) {
      setAmount(saved.amount);
    }
    setRecent(saved.recent ? saved.recent.split(',').filter(Boolean) : []);
    setHydrated(true);
  }, [accountId]);

  useEffect(() => {
    if (!hydrated) {
      return;
    }
    writeLastUsed(accountId, 'move', {
      toAddress,
      amount,
      recent: recent.join(','),
    });
  }, [accountId, toAddress, amount, recent, hydrated]);

  if (!isPrivyConfigured()) {
    return (
      <NotConfiguredState
        title="Transfer is not available"
        description="Sending is not enabled in this environment."
      />
    );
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
        throw new Error('Sign in to approve this payment');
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
      setDone(action);
      setQuote(null);
      if (toAddress.startsWith('0x')) {
        setRecent((current) => [toAddress.trim(), ...current.filter((item) => item !== toAddress.trim())].slice(0, 5));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Transfer failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack spacing={2}>
      <Typography color="text.secondary" sx={{ fontSize: '0.9rem' }}>
        Send from this account. If the destination is elsewhere, you see the estimated amount
        before you confirm.
      </Typography>
      <TextField label="Destination" value={toAddress} onChange={(event) => setToAddress(event.target.value)} />
      {recent.length > 0 ? (
        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
          {recent.map((address) => (
            <Button key={address} variant="text" onClick={() => setToAddress(address)}>
              {`${address.slice(0, 6)}…${address.slice(-4)}`}
            </Button>
          ))}
        </Stack>
      ) : null}
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
      <AmountField label="Amount" value={amount} onChange={setAmount} />
        <TextField
          select
          label="Arrives via"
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
        <Callout tone="info" title="Quote">
          Recipient receives about {quote.target_amount}.
        </Callout>
      ) : null}
      {error ? <Alert severity="error">{error}</Alert> : null}
      {!canTransfer ? (
        <Alert severity="warning">
          {firstDenialMessage(walletDecision) ?? 'Wallet transfers are not available.'}
        </Alert>
      ) : null}
      {done ? (
        <ReceiptCard
          title="Transfer submitted"
          status={done.status}
          rows={[
            { label: 'Amount', value: done.amount ?? '' },
            { label: 'Reference', value: done.tx_hash ?? '', copy: true },
          ]}
          explorerUrl={explorerTxUrl(done.target_chain ?? done.chain ?? destinationChain, done.tx_hash)}
        />
      ) : null}
      <Stack spacing={1.5}>
        <Button
          variant="outlined"
          onClick={() => void onQuote()}
          disabled={busy || !canTransfer || destinationChain === SOURCE_CHAIN}
        >
          {busy ? <CircularProgress size={18} /> : 'Get quote'}
        </Button>
        <Button
          variant="contained"
          onClick={() => setConfirmOpen(true)}
          disabled={busy || !canTransfer || (destinationChain !== SOURCE_CHAIN && !quote)}
        >
          Send
        </Button>
      </Stack>
      <ConfirmMoneyDialog
        open={confirmOpen}
        busy={busy}
        confirmLabel="Approve payment"
        rows={[
          { label: 'Amount', value: amount },
          { label: 'To', value: toAddress || '—' },
        ]}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => {
          setConfirmOpen(false);
          void onSend();
        }}
      />
    </Stack>
  );
}
