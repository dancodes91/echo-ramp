'use client';

import {
  Alert,
  Box,
  Button,
  CircularProgress,
  MenuItem,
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
import {
  createPlatformOfframpOrder,
  createPlatformOnrampOrder,
  listHoneycoinBanks,
  listHoneycoinOperators,
  listHoneycoinUptime,
  quotePlatformOfframp,
  quotePlatformOnramp,
  type PlatformHoneycoinBank,
  type PlatformHoneycoinOperator,
  type PlatformRailOrder,
  type PlatformRailQuote,
} from '@/lib/platformApi';

const FIATS = ['KES', 'NGN', 'UGX', 'GHS'] as const;
const COUNTRY: Record<(typeof FIATS)[number], string> = {
  KES: 'KE',
  NGN: 'NG',
  UGX: 'UG',
  GHS: 'GH',
};

const LAST_KEY = 'honeycoin';

const ONRAMP_METHODS = ['momo', 'bank', 'opay'] as const;
const OFFRAMP_METHODS = ['momo', 'bank', 'paybill', 'till'] as const;

export function HoneycoinCorridorPanel({
  fixedDirection,
  onOrder,
}: {
  fixedDirection?: 'onramp' | 'offramp';
  onOrder?: (order: PlatformRailOrder) => void;
} = {}) {
  const { token, activeAccount, can } = usePlatform();
  const [direction, setDirection] = useState<'onramp' | 'offramp'>(fixedDirection ?? 'onramp');
  const [currency, setCurrency] = useState<(typeof FIATS)[number]>('KES');
  const [method, setMethod] = useState('momo');
  const [amount, setAmount] = useState('');
  const [phone, setPhone] = useState('');
  const [operatorId, setOperatorId] = useState('');
  const [email, setEmail] = useState('');
  const [accountName, setAccountName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [bankCode, setBankCode] = useState('');
  const [quote, setQuote] = useState<PlatformRailQuote | null>(null);
  const [order, setOrder] = useState<PlatformRailOrder | null>(null);
  const [banks, setBanks] = useState<PlatformHoneycoinBank[]>([]);
  const [operators, setOperators] = useState<PlatformHoneycoinOperator[]>([]);
  const [uptime, setUptime] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  const accountId = activeAccount?.account_id ?? null;
  const locked = !can(direction === 'onramp' ? 'fiat.in' : 'fiat.out', 'honeycoin');

  useEffect(() => {
    if (!accountId) {
      return;
    }
    const saved = readLastUsed(accountId, LAST_KEY, {
      currency: 'KES',
      method: 'momo',
      amount: '',
      phone: '',
      operatorId: '',
      email: '',
      accountName: '',
      accountNumber: '',
      bankCode: '',
    });
    if (FIATS.includes(saved.currency as (typeof FIATS)[number])) {
      setCurrency(saved.currency as (typeof FIATS)[number]);
    }
    if (saved.method) {
      setMethod(saved.method);
    }
    if (saved.amount) {
      setAmount(saved.amount);
    }
    setPhone(saved.phone);
    setOperatorId(saved.operatorId);
    setEmail(saved.email);
    setAccountName(saved.accountName);
    setAccountNumber(saved.accountNumber);
    setBankCode(saved.bankCode);
    setHydrated(true);
  }, [accountId]);

  useEffect(() => {
    if (!hydrated) {
      return;
    }
    writeLastUsed(accountId, LAST_KEY, {
      currency,
      method,
      amount,
      phone,
      operatorId,
      email,
      accountName,
      accountNumber,
      bankCode,
    });
  }, [
    accountId,
    currency,
    method,
    amount,
    phone,
    operatorId,
    email,
    accountName,
    accountNumber,
    bankCode,
    hydrated,
  ]);

  useEffect(() => {
    if (!token || !accountId) {
      return;
    }
    const country = COUNTRY[currency];
    void listHoneycoinBanks(token, accountId, country)
      .then((result) => setBanks(result.banks))
      .catch(() => setBanks([]));
    void listHoneycoinOperators(token, accountId, currency)
      .then((result) => {
        setOperators(result.operators);
        setOperatorId((current) => {
          if (current && result.operators.some((item) => item.id === current)) {
            return current;
          }
          return result.operators[0]?.id ?? '';
        });
      })
      .catch(() => setOperators([]));
    void listHoneycoinUptime(token, accountId, currency)
      .then((result) => setUptime(result.currencies[0]?.overallStatus ?? null))
      .catch(() => setUptime(null));
  }, [token, accountId, currency]);

  const onQuote = async () => {
    if (!token || !accountId || !isValidAmount(amount)) {
      return;
    }
    setBusy(true);
    setError(null);
    setOrder(null);
    try {
      const next =
        direction === 'onramp'
          ? await quotePlatformOnramp(token, accountId, {
              provider: 'honeycoin',
              fiat_currency: currency,
              amount: amount.trim(),
              method: method as 'momo' | 'bank' | 'opay',
              country_code: COUNTRY[currency],
            })
          : await quotePlatformOfframp(token, accountId, {
              provider: 'honeycoin',
              fiat_currency: currency,
              amount: amount.trim(),
              method: method as 'momo' | 'bank' | 'paybill' | 'till',
              country_code: COUNTRY[currency],
            });
      setQuote(next);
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
        phone,
        operatorId,
        email,
        accountName,
        accountNumber,
        bankCode,
      }),
    );
    setBusy(true);
    setError(null);
    try {
      const next =
        direction === 'onramp'
          ? await createPlatformOnrampOrder(token, accountId, {
              quote_id: quote.id,
              idempotency_key: idempotencyKey,
              charge_details: {
                phone_number: method === 'momo' ? phone : undefined,
                momo_operator_id: method === 'momo' ? operatorId : undefined,
                email: method !== 'momo' ? email : undefined,
              },
            })
          : await createPlatformOfframpOrder(token, accountId, {
              quote_id: quote.id,
              idempotency_key: idempotencyKey,
              payout_method: {
                account_name: accountName,
                account_number: accountNumber,
                code: method === 'bank' || method === 'momo' ? bankCode || operatorId : undefined,
                business_number: method === 'paybill' ? accountNumber : undefined,
              },
            });
      setOrder(next);
      onOrder?.(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Create failed');
    } finally {
      setBusy(false);
    }
  };

  const methods = direction === 'onramp' ? ONRAMP_METHODS : OFFRAMP_METHODS;
  const expired = quoteExpired(quote);

  return (
    <Stack spacing={2}>
      <Callout tone="info" title="Africa · mobile money and bank">
        Bank details are one-time. Rheza does not choose the payment method for you.
      </Callout>
      {uptime ? (
        <Typography color="text.secondary" sx={{ fontSize: '0.8rem' }}>
          {currency} · {uptime}
        </Typography>
      ) : null}

      {!fixedDirection ? (
        <DirectionTabs
          value={direction}
          onChange={(value) => {
            setDirection(value);
            setQuote(null);
            setOrder(null);
            setMethod('momo');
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
        <TextField
          select
          label="Currency"
          value={currency}
          onChange={(event) => setCurrency(event.target.value as (typeof FIATS)[number])}
        >
          {FIATS.map((item) => (
            <MenuItem key={item} value={item}>
              {item}
            </MenuItem>
          ))}
        </TextField>
        <TextField select label="Method" value={method} onChange={(event) => setMethod(event.target.value)}>
          {methods.map((item) => (
            <MenuItem key={item} value={item}>
              {item}
            </MenuItem>
          ))}
        </TextField>
        <AmountField
          label={direction === 'onramp' ? `${currency} amount` : 'Amount'}
          value={amount}
          onChange={setAmount}
        />

        {direction === 'onramp' && method === 'momo' ? (
          <>
            <TextField
              label="Phone (country code, no +)"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              placeholder="e.g. 2547…"
              autoComplete="tel"
            />
            <TextField
              select
              label="Mobile money operator"
              value={operatorId}
              onChange={(event) => setOperatorId(event.target.value)}
              disabled={operators.length === 0}
              helperText={operators.length === 0 ? 'Operators load for this currency.' : undefined}
            >
              {operators.map((item) => (
                <MenuItem key={item.id} value={item.id}>
                  {item.name}
                </MenuItem>
              ))}
            </TextField>
          </>
        ) : null}
        {direction === 'onramp' && method !== 'momo' ? (
          <TextField label="Email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} />
        ) : null}
        {direction === 'offramp' ? (
          <>
            <TextField
              label="Account name"
              value={accountName}
              onChange={(event) => setAccountName(event.target.value)}
            />
            <TextField
              label={method === 'momo' ? 'Phone (country code, no +)' : 'Account number'}
              value={accountNumber}
              onChange={(event) => setAccountNumber(event.target.value)}
            />
            {method === 'bank' ? (
              <TextField
                select
                label="Bank"
                value={bankCode}
                onChange={(event) => setBankCode(event.target.value)}
                disabled={banks.length === 0}
                helperText={banks.length === 0 ? 'Banks load for this country.' : undefined}
              >
                {banks.map((bank) => (
                  <MenuItem key={bank.code} value={bank.code}>
                    {bank.name}
                  </MenuItem>
                ))}
              </TextField>
            ) : null}
            {method === 'momo' ? (
              <TextField
                select
                label="Operator"
                value={operatorId}
                onChange={(event) => setOperatorId(event.target.value)}
                disabled={operators.length === 0}
              >
                {operators.map((item) => (
                  <MenuItem key={item.id} value={item.id}>
                    {item.name}
                  </MenuItem>
                ))}
              </TextField>
            ) : null}
          </>
        ) : null}
      </Box>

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
          { label: 'Method', value: 'Africa' },
          { label: 'Direction', value: direction === 'onramp' ? 'Add money' : 'Cash out' },
          { label: 'Amount', value: amount },
          { label: 'Currency', value: currency },
          { label: 'Method', value: method },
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
