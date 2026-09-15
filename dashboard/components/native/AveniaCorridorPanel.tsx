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
  createAveniaOrder,
  getAveniaKyc,
  importAveniaKyc,
  lookupAveniaPix,
  quoteAveniaRail,
  startAveniaKyc,
  type PlatformAveniaKyc,
  type PlatformAveniaPixInfo,
  type PlatformRailOrder,
  type PlatformRailQuote,
} from '@/lib/platformApi';

const STUB_PERMIT = {
  r: '0x1111111111111111111111111111111111111111111111111111111111111111',
  s: '0x2222222222222222222222222222222222222222222222222222222222222222',
  v: 27,
  nonce: 0,
};

function secondsLeft(expiresAt: string) {
  return Math.max(0, Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 1000));
}

export function AveniaCorridorPanel({
  fixedDirection,
  onOrder,
}: {
  fixedDirection?: 'onramp' | 'offramp';
  onOrder?: (order: PlatformRailOrder) => void;
} = {}) {
  const { token, activeAccount, canMoveMoney } = usePlatform();
  const [direction, setDirection] = useState<'onramp' | 'offramp'>(fixedDirection ?? 'onramp');
  const [amount, setAmount] = useState('110');
  const [pixKey, setPixKey] = useState('');
  const [importToken, setImportToken] = useState('');
  const [kyc, setKyc] = useState<PlatformAveniaKyc | null>(null);
  const [pixInfo, setPixInfo] = useState<PlatformAveniaPixInfo | null>(null);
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
    void getAveniaKyc(token, accountId)
      .then(setKyc)
      .catch(() => setKyc(null));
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
    if (!token || !accountId) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      setKyc(await startAveniaKyc(token, accountId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'KYC start failed');
    } finally {
      setBusy(false);
    }
  };

  const onImportKyc = async () => {
    if (!token || !accountId || !importToken.trim()) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      setKyc(await importAveniaKyc(token, accountId, importToken.trim()));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'KYC import failed');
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
        await quoteAveniaRail(token, accountId, {
          direction,
          amount: amount.trim(),
        }),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Quote failed');
    } finally {
      setBusy(false);
    }
  };

  const onLookupPix = async () => {
    if (!token || !accountId || !pixKey.trim()) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      setPixInfo(await lookupAveniaPix(token, accountId, pixKey.trim()));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PIX lookup failed');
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
      const deadline = quote.permit?.deadline ?? Math.floor(Date.now() / 1000) + 600;
      const next = await createAveniaOrder(token, accountId, {
        quote_id: quote.id,
        idempotency_key: crypto.randomUUID(),
        pix_key: direction === 'offramp' ? pixKey.trim() : undefined,
        permit:
          direction === 'offramp'
            ? {
                ...STUB_PERMIT,
                deadline,
              }
            : undefined,
      });
      setOrder(next);
      onOrder?.(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Create failed');
    } finally {
      setBusy(false);
    }
  };

  const quoteExpired = remaining === 0;

  return (
    <Stack spacing={2}>
      <Alert severity="info">
        Avenia is the Brazil PIX corridor. Settlement is USDC on Base. Quotes last 15 seconds.
        Rheza does not auto-pick a rail.
      </Alert>

      <Typography sx={{ fontWeight: 700 }}>Avenia KYC</Typography>
      <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
        Status · {kyc?.status ?? 'not_started'}
        {kyc?.sub_account_id ? ` · subaccount ${kyc.sub_account_id.slice(0, 8)}…` : ''}
      </Typography>
      {kyc?.hosted_url ? (
        <Typography sx={{ fontSize: '0.9rem' }}>
          Continue verification at {kyc.hosted_url}
        </Typography>
      ) : null}
      {kyc?.rejection_reason ? <Alert severity="warning">{kyc.rejection_reason}</Alert> : null}
      <Stack direction="row" spacing={1} flexWrap="wrap">
        <Button variant="outlined" onClick={() => void onStartKyc()} disabled={busy || locked}>
          Start KYC
        </Button>
      </Stack>
      <TextField
        label="Sumsub import token"
        value={importToken}
        onChange={(event) => setImportToken(event.target.value)}
      />
      <Button variant="text" onClick={() => void onImportKyc()} disabled={busy || locked || !importToken.trim()}>
        Import Sumsub token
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
              setAmount(value === 'onramp' ? '110' : '20');
            }
          }}
        >
          <ToggleButton value="onramp">Add money</ToggleButton>
          <ToggleButton value="offramp">Cash out</ToggleButton>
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
          label={direction === 'onramp' ? 'BRL amount' : 'USDC amount'}
          value={amount}
          onChange={setAmount}
        />
        {direction === 'offramp' ? (
          <TextField
            label="PIX key"
            value={pixKey}
            onChange={(event) => setPixKey(event.target.value)}
          />
        ) : null}
      </Box>

      {direction === 'offramp' ? (
        <>
          <Button variant="text" onClick={() => void onLookupPix()} disabled={busy || locked || !pixKey.trim()}>
            Look up PIX
          </Button>
          {pixInfo ? (
            <Typography sx={{ fontSize: '0.9rem' }}>
              {pixInfo.name ?? 'Unknown'} · {pixInfo.bank_name ?? 'bank'} · {pixInfo.tax_id ?? ''}
            </Typography>
          ) : null}
          <Alert severity="info">
            Stub mode sends a dummy EIP-2612 permit. Live tickets need a wallet signature against
            the quoted typed data.
          </Alert>
        </>
      ) : null}

      {error ? <Alert severity="error">{error}</Alert> : null}
      {quote ? (
        <Alert severity={quoteExpired ? 'warning' : 'success'}>
          {quote.fiat_amount} {quote.fiat_currency} ↔ {quote.crypto_amount} {quote.asset}.{' '}
          {quoteExpired ? 'Quote expired — request a new one.' : `Expires in ${remaining ?? 15}s.`}
        </Alert>
      ) : null}
      {order ? <RailOrderReceipt order={order} /> : null}

      <Stack spacing={1.5}>
        <Button variant="outlined" onClick={() => void onQuote()} disabled={busy || locked || !isValidAmount(amount)}>
          {busy ? <CircularProgress size={18} /> : 'Quote'}
        </Button>
        <Button
          variant="contained"
          onClick={() => setConfirmOpen(true)}
          disabled={busy || locked || !quote || quoteExpired || (direction === 'offramp' && !pixKey.trim())}
        >
          Create order
        </Button>
      </Stack>
      <ConfirmMoneyDialog
        open={confirmOpen}
        busy={busy}
        confirmLabel="Create order"
        rows={[
          { label: 'Rail', value: 'Avenia' },
          { label: 'Direction', value: direction === 'onramp' ? 'Add money' : 'Cash out' },
          { label: 'Amount', value: amount },
          ...(direction === 'offramp' ? [{ label: 'PIX key', value: pixKey }] : []),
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
