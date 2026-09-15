'use client';

import {
  Alert,
  Box,
  Button,
  CircularProgress,
  MenuItem,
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

export function HoneycoinCorridorPanel({
  fixedDirection,
  onOrder,
}: {
  fixedDirection?: 'onramp' | 'offramp';
  onOrder?: (order: PlatformRailOrder) => void;
} = {}) {
  const { token, activeAccount, canMoveMoney } = usePlatform();
  const [direction, setDirection] = useState<'onramp' | 'offramp'>(fixedDirection ?? 'onramp');
  const [currency, setCurrency] = useState<(typeof FIATS)[number]>('KES');
  const [method, setMethod] = useState('momo');
  const [amount, setAmount] = useState('5000');
  const [phone, setPhone] = useState('254719624551');
  const [operatorId, setOperatorId] = useState('mpesa');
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

  const accountId = activeAccount?.account_id ?? null;
  const locked = !canMoveMoney;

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
        if (result.operators[0] && !result.operators.some((item) => item.id === operatorId)) {
          setOperatorId(result.operators[0].id);
        }
      })
      .catch(() => setOperators([]));
    void listHoneycoinUptime(token, accountId, currency)
      .then((result) => setUptime(result.currencies[0]?.overallStatus ?? null))
      .catch(() => setUptime(null));
  }, [token, accountId, currency, operatorId]);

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
      const next =
        direction === 'onramp'
          ? await createPlatformOnrampOrder(token, accountId, {
              quote_id: quote.id,
              idempotency_key: crypto.randomUUID(),
              charge_details: {
                phone_number: method === 'momo' ? phone : undefined,
                momo_operator_id: method === 'momo' ? operatorId : undefined,
                email: method !== 'momo' ? email : undefined,
              },
            })
          : await createPlatformOfframpOrder(token, accountId, {
              quote_id: quote.id,
              idempotency_key: crypto.randomUUID(),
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

  return (
    <Stack spacing={2}>
      <Alert severity="info">
        Honeycoin is the Africa corridor. Settlement is USDC on Base. On-ramp can land on a host
        exchange deposit when settlement is configured; off-ramp always starts from the user Privy
        wallet. Bank details are one-time. Rheza does not auto-pick a rail.
      </Alert>
      {uptime ? (
        <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
          {currency} corridor status · {uptime}
        </Typography>
      ) : null}

      {!fixedDirection ? (
        <ToggleButtonGroup
          exclusive
          value={direction}
          onChange={(_, value: 'onramp' | 'offramp' | null) => {
            if (value) {
              setDirection(value);
              setQuote(null);
              setOrder(null);
              setMethod('momo');
              setAmount(value === 'onramp' ? '5000' : '50');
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
      <TextField select label="Currency" value={currency} onChange={(event) => setCurrency(event.target.value as (typeof FIATS)[number])}>
        {FIATS.map((item) => (
          <MenuItem key={item} value={item}>
            {item}
          </MenuItem>
        ))}
      </TextField>
      <TextField
        select
        label="Method"
        value={method}
        onChange={(event) => setMethod(event.target.value)}
      >
        {(direction === 'onramp' ? ['momo', 'bank', 'opay'] : ['momo', 'bank', 'paybill', 'till']).map((item) => (
          <MenuItem key={item} value={item}>
            {item}
          </MenuItem>
        ))}
      </TextField>
      <AmountField
        label={direction === 'onramp' ? `${currency} amount` : 'USDC amount'}
        value={amount}
        onChange={setAmount}
      />

      {direction === 'onramp' && method === 'momo' ? (
        <>
          <TextField
            label="Phone (country code, no +)"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
          />
          <TextField
            select
            label="Mobile money operator"
            value={operatorId}
            onChange={(event) => setOperatorId(event.target.value)}
          >
            {(operators.length ? operators : [{ id: 'mpesa', name: 'M-Pesa' }]).map((item) => (
              <MenuItem key={item.id} value={item.id}>
                {item.name}
              </MenuItem>
            ))}
          </TextField>
        </>
      ) : null}
      {direction === 'onramp' && method !== 'momo' ? (
        <TextField label="Email" value={email} onChange={(event) => setEmail(event.target.value)} />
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
            >
              {(operators.length ? operators : [{ id: 'mpesa', name: 'M-Pesa' }]).map((item) => (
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
      {quote ? (
        <Alert severity="success">
          {quote.fiat_amount} {quote.fiat_currency} ↔ {quote.crypto_amount} {quote.asset}. Expires{' '}
          {new Date(quote.expires_at).toLocaleTimeString()}.
        </Alert>
      ) : null}
      {order ? <RailOrderReceipt order={order} /> : null}

      <Stack spacing={1.5}>
        <Button variant="outlined" onClick={() => void onQuote()} disabled={busy || locked || !isValidAmount(amount)}>
          {busy ? <CircularProgress size={18} /> : 'Quote'}
        </Button>
        <Button variant="contained" onClick={() => setConfirmOpen(true)} disabled={busy || locked || !quote}>
          Create order
        </Button>
      </Stack>
      <ConfirmMoneyDialog
        open={confirmOpen}
        busy={busy}
        confirmLabel="Create order"
        rows={[
          { label: 'Rail', value: 'Honeycoin' },
          { label: 'Direction', value: direction === 'onramp' ? 'Add money' : 'Cash out' },
          { label: 'Amount', value: amount },
          { label: 'Currency', value: currency },
          { label: 'Method', value: method },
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
