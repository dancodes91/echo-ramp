'use client';

import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import { useEffect, useState } from 'react';

import { RailOrderReceipt } from '@/components/native/RailOrderReceipt';
import { usePlatform } from '@/components/platform/PlatformProvider';
import { AmountField } from '@/components/system/AmountField';
import { ConfirmMoneyDialog } from '@/components/system/ConfirmMoneyDialog';
import { isValidAmount } from '@/lib/forms/amount';
import {
  createOnmetaOrder,
  getOnmetaKyc,
  getOnmetaLimits,
  linkOnmetaBank,
  linkOnmetaUpi,
  quoteOnmetaRail,
  startOnmetaKyc,
  submitOnmetaTxHash,
  submitOnmetaUtr,
  type PlatformOnmetaKyc,
  type PlatformOnmetaLimits,
  type PlatformRailOrder,
  type PlatformRailQuote,
} from '@/lib/platformApi';

function secondsLeft(expiresAt: string) {
  return Math.max(0, Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 1000));
}

export function OnMetaCorridorPanel({
  fixedDirection,
  onOrder,
}: {
  fixedDirection?: 'onramp' | 'offramp';
  onOrder?: (order: PlatformRailOrder) => void;
} = {}) {
  const { token, activeAccount, canMoveMoney } = usePlatform();
  const [direction, setDirection] = useState<'onramp' | 'offramp'>(fixedDirection ?? 'onramp');
  const [method, setMethod] = useState<'INR_UPI' | 'INR_IMPS'>('INR_UPI');
  const [amount, setAmount] = useState('500');
  const [email, setEmail] = useState('');
  const [utr, setUtr] = useState('');
  const [txHash, setTxHash] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [ifsc, setIfsc] = useState('');
  const [upiId, setUpiId] = useState('');
  const [kyc, setKyc] = useState<PlatformOnmetaKyc | null>(null);
  const [limits, setLimits] = useState<PlatformOnmetaLimits | null>(null);
  const [quote, setQuote] = useState<PlatformRailQuote | null>(null);
  const [order, setOrder] = useState<PlatformRailOrder | null>(null);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const accountId = activeAccount?.account_id ?? null;
  const locked = !canMoveMoney;

  useEffect(() => {
    if (!token || !accountId) {
      return;
    }
    void getOnmetaKyc(token, accountId)
      .then((next) => {
        setKyc(next);
        if (next.email) {
          setEmail(next.email);
        }
      })
      .catch(() => setKyc(null));
    void getOnmetaLimits(token, accountId)
      .then(setLimits)
      .catch(() => setLimits(null));
  }, [token, accountId]);

  useEffect(() => {
    if (!quote) {
      setRemaining(null);
      return;
    }
    const tick = () => setRemaining(secondsLeft(quote.expires_at));
    tick();
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [quote]);

  const onStartKyc = async () => {
    if (!token || !accountId || !email.trim()) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      setKyc(await startOnmetaKyc(token, accountId, { email: email.trim() }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'KYC start failed');
    } finally {
      setBusy(false);
    }
  };

  const onQuote = async () => {
    if (!token || !accountId || !isValidAmount(amount)) {
      return;
    }
    setBusy(true);
    setError(null);
    setOrder(null);
    try {
      setQuote(
        await quoteOnmetaRail(token, accountId, {
          direction,
          amount: amount.trim(),
          method: direction === 'onramp' ? method : undefined,
        }),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Quote failed');
    } finally {
      setBusy(false);
    }
  };

  const onCreate = async () => {
    if (!token || !accountId || !quote) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const next = await createOnmetaOrder(token, accountId, {
        quote_id: quote.id,
        idempotency_key: crypto.randomUUID(),
        payment_mode: direction === 'onramp' ? method : undefined,
        bank_details:
          accountNumber.trim() && ifsc.trim()
            ? { account_number: accountNumber.trim(), ifsc: ifsc.trim() }
            : undefined,
        upi: upiId.trim() ? { upi_id: upiId.trim() } : undefined,
      });
      setOrder(next);
      onOrder?.(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Create failed');
    } finally {
      setBusy(false);
    }
  };

  const onSubmitUtr = async () => {
    if (!token || !accountId || !order || !utr.trim()) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      setOrder(await submitOnmetaUtr(token, accountId, order.id, utr.trim()));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'UTR submit failed');
    } finally {
      setBusy(false);
    }
  };

  const onSubmitTxHash = async () => {
    if (!token || !accountId || !order || !txHash.trim()) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      setOrder(await submitOnmetaTxHash(token, accountId, order.id, txHash.trim()));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Tx hash submit failed');
    } finally {
      setBusy(false);
    }
  };

  const onLinkBank = async () => {
    if (!token || !accountId || !accountNumber.trim() || !ifsc.trim()) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await linkOnmetaBank(token, accountId, {
        account_number: accountNumber.trim(),
        ifsc: ifsc.trim(),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bank link failed');
    } finally {
      setBusy(false);
    }
  };

  const onLinkUpi = async () => {
    if (!token || !accountId || !upiId.trim()) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await linkOnmetaUpi(token, accountId, { upi_id: upiId.trim() });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'UPI link failed');
    } finally {
      setBusy(false);
    }
  };

  const quoteExpired = remaining === 0;

  return (
    <Stack spacing={2}>
      <Alert severity="warning">
        OnMeta is the India INR corridor. Settlement is USDC on Base. Buy quotes last 60 seconds;
        sell quotes last 30 seconds. Orders expire in 3 hours if the UTR is not submitted. Basic
        KYC is typically ₹100,000 per transaction and ₹20,000 per day. Link a bank or UPI and wait
        for penny-drop SUCCESS before creating an order.
      </Alert>

      {limits ? (
        <Alert severity="info">
          Remaining OnMeta limit · ₹{limits.remaining_amount} of ₹{limits.user_limit}. {limits.note}
        </Alert>
      ) : null}

      <Typography sx={{ fontWeight: 700 }}>OnMeta KYC</Typography>
      <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
        Status · {kyc?.status ?? 'not_started'}
        {kyc?.email ? ` · ${kyc.email}` : ''}
      </Typography>
      {kyc?.hosted_url ? (
        <Typography sx={{ fontSize: '0.9rem', wordBreak: 'break-all' }}>
          Continue verification at {kyc.hosted_url}
        </Typography>
      ) : null}
      {kyc?.rejection_reason ? <Alert severity="warning">{kyc.rejection_reason}</Alert> : null}
      <TextField
        label="Email for OnMeta KYC"
        value={email}
        onChange={(event) => setEmail(event.target.value)}
      />
      <Button variant="outlined" onClick={() => void onStartKyc()} disabled={busy || locked || !email.trim()}>
        Start KYC
      </Button>

      {!fixedDirection ? (
        <ToggleButtonGroup
          exclusive
          value={direction}
          onChange={(_, value: 'onramp' | 'offramp' | null) => {
            if (value) {
              setDirection(value);
              setQuote(null);
              setOrder(null);
              setAmount(value === 'onramp' ? '500' : '10');
            }
          }}
        >
          <ToggleButton value="onramp">Add money</ToggleButton>
          <ToggleButton value="offramp">Cash out</ToggleButton>
        </ToggleButtonGroup>
      ) : null}

      {direction === 'onramp' ? (
        <ToggleButtonGroup
          exclusive
          value={method}
          onChange={(_, value: 'INR_UPI' | 'INR_IMPS' | null) => {
            if (value) {
              setMethod(value);
              setQuote(null);
            }
          }}
        >
          <ToggleButton value="INR_UPI">UPI</ToggleButton>
          <ToggleButton value="INR_IMPS">IMPS</ToggleButton>
        </ToggleButtonGroup>
      ) : null}

      <Typography sx={{ fontWeight: 700 }}>Payment details</Typography>
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' },
          gap: 2,
        }}
      >
        <AmountField
          label={direction === 'onramp' ? 'INR amount' : 'USDC amount'}
          value={amount}
          onChange={setAmount}
        />
        <TextField
          label="Linked bank account number"
          value={accountNumber}
          onChange={(event) => setAccountNumber(event.target.value)}
        />
        <TextField label="IFSC" value={ifsc} onChange={(event) => setIfsc(event.target.value)} />
        {direction === 'onramp' && method === 'INR_UPI' ? (
          <TextField
            label="Linked UPI ID"
            value={upiId}
            onChange={(event) => setUpiId(event.target.value)}
          />
        ) : null}
      </Box>
      <Button
        variant="text"
        onClick={() => void onLinkBank()}
        disabled={busy || locked || !accountNumber.trim() || !ifsc.trim()}
      >
        Link bank
      </Button>

      {direction === 'onramp' && method === 'INR_UPI' ? (
        <Button variant="text" onClick={() => void onLinkUpi()} disabled={busy || locked || !upiId.trim()}>
          Link UPI
        </Button>
      ) : null}

      {error ? <Alert severity="error">{error}</Alert> : null}
      {quote ? (
        <Alert severity={quoteExpired ? 'warning' : 'success'}>
          {quote.fiat_amount} {quote.fiat_currency} ↔ {quote.crypto_amount} {quote.asset}.{' '}
          {quoteExpired
            ? 'Quote expired — request a new one.'
            : `Expires in ${remaining ?? 0}s.`}
        </Alert>
      ) : null}
      {order ? (
        <RailOrderReceipt
          order={order}
          extra={
            <Stack spacing={1}>
              {order.instruction.requires_utr ? (
                <>
                  <TextField
                    label="UTR after payment"
                    value={utr}
                    onChange={(event) => setUtr(event.target.value)}
                  />
                  <Button
                    variant="outlined"
                    onClick={() => void onSubmitUtr()}
                    disabled={busy || locked || !utr.trim()}
                  >
                    Submit UTR
                  </Button>
                </>
              ) : null}
              {order.instruction.requires_tx_hash ? (
                <>
                  <TextField
                    label="Transaction hash after send"
                    value={txHash}
                    onChange={(event) => setTxHash(event.target.value)}
                  />
                  <Button
                    variant="outlined"
                    onClick={() => void onSubmitTxHash()}
                    disabled={busy || locked || !txHash.trim()}
                  >
                    Submit tx hash
                  </Button>
                </>
              ) : null}
            </Stack>
          }
        />
      ) : null}

      <Stack spacing={1.5}>
        <Button variant="outlined" onClick={() => void onQuote()} disabled={busy || locked || !isValidAmount(amount)}>
          {busy ? <CircularProgress size={18} /> : 'Quote'}
        </Button>
        <Button
          variant="contained"
          onClick={() => setConfirmOpen(true)}
          disabled={busy || locked || !quote || quoteExpired}
        >
          Create order
        </Button>
      </Stack>
      <ConfirmMoneyDialog
        open={confirmOpen}
        busy={busy}
        confirmLabel="Create order"
        rows={[
          { label: 'Rail', value: 'OnMeta' },
          { label: 'Direction', value: direction === 'onramp' ? 'Add money' : 'Cash out' },
          { label: 'Amount', value: amount },
          { label: 'Method', value: method.replace('INR_', '') },
          ...(quote
            ? [{ label: 'Quote', value: `${quote.fiat_amount} ${quote.fiat_currency} ↔ ${quote.crypto_amount} ${quote.asset}` }]
            : []),
        ]}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => {
          setConfirmOpen(false);
          void onCreate();
        }}
      />
    </Stack>
  );
}
