'use client';

import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useEffect, useState } from 'react';

import { Callout } from '@/components/native/Callout';
import { DirectionTabs } from '@/components/native/DirectionTabs';
import { FilterChips } from '@/components/native/FilterChips';
import { QuoteCard, quoteExpired } from '@/components/native/QuoteCard';
import { RailOrderReceipt } from '@/components/native/RailOrderReceipt';
import { usePlatform } from '@/components/platform/PlatformProvider';
import { idempotencyKeyForAttempt } from '@/lib/idempotency-attempt';
import { AmountField } from '@/components/system/AmountField';
import { ConfirmMoneyDialog } from '@/components/system/ConfirmMoneyDialog';
import { isValidAmount } from '@/lib/forms/amount';
import { readLastUsed, writeLastUsed } from '@/lib/lastUsed';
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

const LAST_KEY = 'onmeta';

export function OnMetaCorridorPanel({
  fixedDirection,
  onOrder,
}: {
  fixedDirection?: 'onramp' | 'offramp';
  onOrder?: (order: PlatformRailOrder) => void;
} = {}) {
  const { token, activeAccount, can } = usePlatform();
  const [direction, setDirection] = useState<'onramp' | 'offramp'>(fixedDirection ?? 'onramp');
  const [method, setMethod] = useState<'INR_UPI' | 'INR_IMPS'>('INR_UPI');
  const [amount, setAmount] = useState('');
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  const accountId = activeAccount?.account_id ?? null;
  const canSetUpProvider = can('setup.fiat_provider');
  const locked = !can(direction === 'onramp' ? 'fiat.in' : 'fiat.out', 'onmeta');
  const kycStatus = kyc?.status?.toLowerCase() ?? 'not_started';
  const kycApproved = kycStatus === 'approved';
  const expired = quoteExpired(quote);

  useEffect(() => {
    if (!accountId) {
      return;
    }
    const saved = readLastUsed(accountId, LAST_KEY, {
      amount: '',
      method: 'INR_UPI',
      email: '',
      accountNumber: '',
      ifsc: '',
      upiId: '',
    });
    if (saved.amount) {
      setAmount(saved.amount);
    }
    if (saved.method === 'INR_UPI' || saved.method === 'INR_IMPS') {
      setMethod(saved.method);
    }
    setEmail(saved.email);
    setAccountNumber(saved.accountNumber);
    setIfsc(saved.ifsc);
    setUpiId(saved.upiId);
    setHydrated(true);
  }, [accountId]);

  useEffect(() => {
    if (!hydrated) {
      return;
    }
    writeLastUsed(accountId, LAST_KEY, {
      amount,
      method,
      email,
      accountNumber,
      ifsc,
      upiId,
    });
  }, [accountId, amount, method, email, accountNumber, ifsc, upiId, hydrated]);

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

  const onStartKyc = async () => {
    if (!token || !accountId || !email.trim()) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const next = await startOnmetaKyc(token, accountId, { email: email.trim() });
      setKyc(next);
      if (next.hosted_url) {
        window.open(next.hosted_url, '_blank', 'noopener,noreferrer');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Identity check failed');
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
      setQuote(null);
      setError(err instanceof Error ? err.message : 'Quote failed');
    } finally {
      setBusy(false);
    }
  };

  const onCreate = async () => {
    if (!token || !accountId || !quote || order) {
      return;
    }
    const idempotencyKey = idempotencyKeyForAttempt(
      JSON.stringify({
        quote: quote.id,
        direction,
        method,
        accountNumber: accountNumber.trim(),
        ifsc: ifsc.trim(),
        upi: upiId.trim(),
      }),
    );
    setBusy(true);
    setError(null);
    try {
      const next = await createOnmetaOrder(token, accountId, {
        quote_id: quote.id,
        idempotency_key: idempotencyKey,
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

  const needsUtr = Boolean(order?.instruction.requires_utr);
  const needsTxHash = Boolean(order?.instruction.requires_tx_hash);

  return (
    <Stack spacing={2}>
      <Callout tone="info" title="India · UPI or bank">
        Add-money quotes last 60 seconds. Cash-out quotes last 30 seconds. Submit the payment
        reference within 3 hours. Link a bank or UPI and wait until the small test deposit succeeds.
      </Callout>

      {limits ? (
        <Typography color="text.secondary" sx={{ fontSize: '0.8rem' }}>
          Remaining limit · ₹{limits.remaining_amount} of ₹{limits.user_limit}
          {limits.note ? ` · ${limits.note}` : ''}
        </Typography>
      ) : null}

      <Typography sx={{ fontWeight: 700 }}>Identity check</Typography>
      {kycApproved ? (
        <Callout tone="success" title="Ready">
          India has accepted this account{kyc?.email ? ` for ${kyc.email}` : ''}.
        </Callout>
      ) : (
        <Stack spacing={1.25}>
          <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
            Status · {kyc?.status ?? 'not_started'}
            {kyc?.email ? ` · ${kyc.email}` : ''}
          </Typography>
          {kyc?.rejection_reason ? <Alert severity="warning">{kyc.rejection_reason}</Alert> : null}
          <TextField
            label="Email for India"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
          {kyc?.hosted_url ? (
            <Button
              variant="contained"
              component="a"
              href={kyc.hosted_url}
              target="_blank"
              rel="noopener noreferrer"
            >
              Continue identity check
            </Button>
          ) : (
            <Button
              variant="contained"
              onClick={() => void onStartKyc()}
              disabled={busy || !canSetUpProvider || !email.trim()}
            >
              Start identity check
            </Button>
          )}
        </Stack>
      )}

      {!fixedDirection ? (
        <DirectionTabs
          value={direction}
          onChange={(value) => {
            setDirection(value);
            setQuote(null);
            setOrder(null);
          }}
        />
      ) : null}

      {direction === 'onramp' ? (
        <Stack spacing={1}>
          <Typography color="text.secondary" sx={{ fontSize: '0.8rem', fontWeight: 600 }}>
            Pay with
          </Typography>
          <FilterChips
            value={method}
            options={[
              { id: 'INR_UPI', label: 'UPI' },
              { id: 'INR_IMPS', label: 'Bank transfer' },
            ]}
            onChange={(value) => {
              setMethod(value);
              setQuote(null);
            }}
          />
        </Stack>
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
          label={direction === 'onramp' ? 'INR amount' : 'Amount'}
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
            label="Linked UPI ID / VPA"
            value={upiId}
            onChange={(event) => setUpiId(event.target.value)}
            placeholder="name@bank"
          />
        ) : null}
      </Box>
      <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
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
      </Stack>

      {error ? <Alert severity="error">{error}</Alert> : null}
      {quote ? <QuoteCard quote={quote} /> : null}

      {order ? (
        <Stack spacing={2}>
          <RailOrderReceipt
            order={order}
            extra={
              needsUtr || needsTxHash ? (
                <Stack spacing={1.5} sx={{ mt: 1 }}>
                  {needsUtr ? (
                    <>
                      <Typography sx={{ fontWeight: 700, fontSize: '0.85rem' }}>
                        After you pay — submit UTR
                      </Typography>
                      <TextField
                        label="UTR"
                        value={utr}
                        onChange={(event) => setUtr(event.target.value)}
                      />
                      <Button
                        variant="contained"
                        onClick={() => void onSubmitUtr()}
                        disabled={busy || locked || !utr.trim()}
                      >
                        Submit UTR
                      </Button>
                    </>
                  ) : null}
                  {needsTxHash ? (
                    <>
                      <Typography sx={{ fontWeight: 700, fontSize: '0.85rem' }}>
                        After you send the payment — submit the reference
                      </Typography>
                      <TextField
                        label="Payment reference"
                        value={txHash}
                        onChange={(event) => setTxHash(event.target.value)}
                      />
                      <Button
                        variant="contained"
                        onClick={() => void onSubmitTxHash()}
                        disabled={busy || locked || !txHash.trim()}
                      >
                        Submit reference
                      </Button>
                    </>
                  ) : null}
                </Stack>
              ) : null
            }
          />
        </Stack>
      ) : null}

      <Stack spacing={1.5}>
        <Button variant="outlined" onClick={() => void onQuote()} disabled={busy || locked || !isValidAmount(amount)}>
          {busy ? <CircularProgress size={18} /> : 'Quote'}
        </Button>
        <Button
          variant="contained"
          onClick={() => setConfirmOpen(true)}
          disabled={busy || locked || !quote || expired}
        >
          Create order
        </Button>
      </Stack>
      <ConfirmMoneyDialog
        open={confirmOpen}
        busy={busy}
        confirmLabel="Create order"
        rows={[
          { label: 'Method', value: 'India' },
          { label: 'Direction', value: direction === 'onramp' ? 'Add money' : 'Cash out' },
          { label: 'Amount', value: amount },
          { label: 'Method', value: method.replace('INR_', '') },
          ...(quote
            ? [{ label: 'Quote', value: `${quote.fiat_amount} ${quote.fiat_currency} → ${quote.crypto_amount}` }]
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
