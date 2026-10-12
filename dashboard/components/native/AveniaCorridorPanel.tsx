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
import { QuoteCard, quoteExpired } from '@/components/native/QuoteCard';
import { RailOrderReceipt } from '@/components/native/RailOrderReceipt';
import { usePlatform } from '@/components/platform/PlatformProvider';
import { idempotencyKeyForAttempt } from '@/lib/idempotency-attempt';
import { AmountField } from '@/components/system/AmountField';
import { ConfirmMoneyDialog } from '@/components/system/ConfirmMoneyDialog';
import { isValidAmount } from '@/lib/forms/amount';
import { readLastUsed, writeLastUsed } from '@/lib/lastUsed';
import { permitNonce, splitEip2612Signature } from '@/lib/permit';
import { isPrivyConfigured, useEchoPrivyWallet } from '@/lib/privy';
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

const LAST_KEY = 'avenia';

export function AveniaCorridorPanel({
  fixedDirection,
  onOrder,
}: {
  fixedDirection?: 'onramp' | 'offramp';
  onOrder?: (order: PlatformRailOrder) => void;
} = {}) {
  const { token, activeAccount, can } = usePlatform();
  const privy = useEchoPrivyWallet();
  const [direction, setDirection] = useState<'onramp' | 'offramp'>(fixedDirection ?? 'onramp');
  const [amount, setAmount] = useState('');
  const [pixKey, setPixKey] = useState('');
  const [importToken, setImportToken] = useState('');
  const [kyc, setKyc] = useState<PlatformAveniaKyc | null>(null);
  const [pixInfo, setPixInfo] = useState<PlatformAveniaPixInfo | null>(null);
  const [quote, setQuote] = useState<PlatformRailQuote | null>(null);
  const [order, setOrder] = useState<PlatformRailOrder | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  const accountId = activeAccount?.account_id ?? null;
  const canSetUpProvider = can('setup.fiat_provider');
  const locked = !can(direction === 'onramp' ? 'fiat.in' : 'fiat.out', 'avenia');
  const kycStatus = kyc?.status?.toLowerCase() ?? 'not_started';
  const kycApproved = kycStatus === 'approved';
  const expired = quoteExpired(quote);

  useEffect(() => {
    if (!accountId) {
      return;
    }
    const saved = readLastUsed(accountId, LAST_KEY, { amount: '', pixKey: '' });
    if (saved.amount) {
      setAmount(saved.amount);
    }
    setPixKey(saved.pixKey);
    setHydrated(true);
  }, [accountId]);

  useEffect(() => {
    if (!hydrated) {
      return;
    }
    writeLastUsed(accountId, LAST_KEY, { amount, pixKey });
  }, [accountId, amount, pixKey, hydrated]);

  useEffect(() => {
    if (!token || !accountId) {
      return;
    }
    void getAveniaKyc(token, accountId)
      .then(setKyc)
      .catch(() => setKyc(null));
  }, [token, accountId]);

  const onStartKyc = async () => {
    if (!token || !accountId) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const next = await startAveniaKyc(token, accountId);
      setKyc(next);
      if (next.hosted_url) {
        window.open(next.hosted_url, '_blank', 'noopener,noreferrer');
      }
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
      setQuote(null);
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
    if (!token || !accountId || !quote || order) {
      return;
    }
    const idempotencyKey = idempotencyKeyForAttempt(
      JSON.stringify({ quote: quote.id, direction, pixKey: pixKey.trim() }),
    );
    setBusy(true);
    setError(null);
    try {
      let permit:
        | { r: string; s: string; v: number; nonce: number; deadline: number }
        | undefined;
      if (direction === 'offramp') {
        const typedData = quote.permit?.typed_data;
        if (!typedData) {
          throw new Error(
            'This cash-out needs a fresh approval from this quote. Request a new quote and approve the payment.',
          );
        }
        if (!isPrivyConfigured() || !privy.authenticated) {
          throw new Error('Sign in to approve this cash-out.');
        }
        const result = await privy.signTypedData(typedData as never);
        const signature =
          typeof result === 'string' ? result : String((result as { signature?: string }).signature ?? '');
        const split = splitEip2612Signature(signature);
        permit = {
          ...split,
          nonce: permitNonce(typedData),
          deadline: quote.permit?.deadline ?? Math.floor(Date.now() / 1000) + 600,
        };
      }
      const next = await createAveniaOrder(token, accountId, {
        quote_id: quote.id,
        idempotency_key: idempotencyKey,
        pix_key: direction === 'offramp' ? pixKey.trim() : undefined,
        permit,
      });
      setOrder(next);
      onOrder?.(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Create failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack spacing={2}>
      <Callout tone="info" title="Brazil · PIX">
        Quotes last 15 seconds. Cash-out asks you to approve the payment.
      </Callout>

      <Typography sx={{ fontWeight: 700 }}>Identity check</Typography>
      {kycApproved ? (
        <Callout tone="success" title="Ready">
          Level 1 is approved. You can quote PIX tickets.
        </Callout>
      ) : (
        <Stack spacing={1.25}>
          <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
            Status · {kyc?.status ?? 'not_started'}
            {kyc?.sub_account_id ? ` · subaccount ${kyc.sub_account_id.slice(0, 8)}…` : ''}
          </Typography>
          {kyc?.rejection_reason ? <Alert severity="warning">{kyc.rejection_reason}</Alert> : null}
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
            <Button variant="contained" onClick={() => void onStartKyc()} disabled={busy || !canSetUpProvider}>
              Start identity check
            </Button>
          )}
          <TextField
            label="Optional identity import token"
            value={importToken}
            onChange={(event) => setImportToken(event.target.value)}
          />
          <Button
            variant="text"
            onClick={() => void onImportKyc()}
            disabled={busy || !canSetUpProvider || !importToken.trim()}
            sx={{ alignSelf: 'flex-start' }}
          >
            Import identity details
          </Button>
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

      <Typography sx={{ fontWeight: 700 }}>Payment details</Typography>
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' },
          gap: 2,
        }}
      >
        <AmountField
          label={direction === 'onramp' ? 'BRL amount' : 'Amount'}
          value={amount}
          onChange={setAmount}
        />
        {direction === 'offramp' ? (
          <TextField
            label="PIX key"
            value={pixKey}
            onChange={(event) => setPixKey(event.target.value)}
            placeholder="CPF, email, phone, or EVP"
          />
        ) : null}
      </Box>

      {direction === 'offramp' ? (
        <Stack spacing={1}>
          <Button
            variant="text"
            onClick={() => void onLookupPix()}
            disabled={busy || locked || !pixKey.trim()}
            sx={{ alignSelf: 'flex-start' }}
          >
            Look up PIX
          </Button>
          {pixInfo ? (
            <Typography sx={{ fontSize: '0.9rem' }}>
              {pixInfo.name ?? 'Unknown'} · {pixInfo.bank_name ?? 'bank'} · {pixInfo.tax_id ?? ''}
            </Typography>
          ) : null}
          {!privy.authenticated && isPrivyConfigured() ? (
            <Callout
              tone="warning"
              title="Approval required"
              action={
                <Button variant="outlined" onClick={() => void privy.login()}>
                  Sign in
                </Button>
              }
            >
              Cash-out asks you to approve the payment from this quote. A sample approval is never
              sent.
            </Callout>
          ) : (
            <Callout tone="info">
              Creating the payment asks you to approve this quote. A sample approval is never sent.
            </Callout>
          )}
        </Stack>
      ) : null}

      {error ? <Alert severity="error">{error}</Alert> : null}
      {quote ? <QuoteCard quote={quote} /> : null}
      {order ? <RailOrderReceipt order={order} /> : null}

      <Stack spacing={1.5}>
        <Button variant="outlined" onClick={() => void onQuote()} disabled={busy || locked || !isValidAmount(amount)}>
          {busy ? <CircularProgress size={18} /> : 'Quote'}
        </Button>
        <Button
          variant="contained"
          onClick={() => setConfirmOpen(true)}
          disabled={
            busy ||
            locked ||
            !quote ||
            expired ||
            (direction === 'offramp' && !pixKey.trim())
          }
        >
          Create order
        </Button>
      </Stack>
      <ConfirmMoneyDialog
        open={confirmOpen}
        busy={busy}
        confirmLabel="Approve payment"
        rows={[
          { label: 'Method', value: 'Brazil · PIX' },
          { label: 'Direction', value: direction === 'onramp' ? 'Add money' : 'Cash out' },
          { label: 'Amount', value: amount },
          ...(direction === 'offramp' ? [{ label: 'PIX key', value: pixKey }] : []),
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
