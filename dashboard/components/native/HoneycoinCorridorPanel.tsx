'use client';

import {
  Alert,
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

import { usePlatform } from '@/components/platform/PlatformProvider';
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

function isValidAmount(value: string) {
  return /^\d+(\.\d{1,6})?$/.test(value.trim()) && Number(value) > 0;
}

function instructionLines(order: PlatformRailOrder): Array<{ label: string; value: string }> {
  const instruction = order.instruction;
  const kind = typeof instruction.kind === 'string' ? instruction.kind : '';
  if (kind === 'mobile_money') {
    return [
      { label: 'Action', value: 'Approve the mobile money prompt on the handset' },
      { label: 'Phone', value: String(instruction.phone_number ?? '') },
      { label: 'Operator', value: String(instruction.operator ?? '') },
    ];
  }
  if (kind === 'bank_transfer') {
    return [
      { label: 'Action', value: 'Pay this one-time account. Do not save it as a standing account.' },
      { label: 'Account name', value: String(instruction.account_name ?? '') },
      { label: 'Account number', value: String(instruction.account_number ?? '') },
      { label: 'Bank', value: String(instruction.bank_name ?? '') },
      { label: 'Expires', value: String(instruction.expires_at ?? 'soon') },
    ];
  }
  if (kind === 'hosted') {
    return [{ label: 'Continue at', value: String(instruction.url ?? '') }];
  }
  if (kind === 'evm_erc20') {
    return [
      { label: 'Action', value: 'Send this exact USDC amount from your Privy wallet on Base' },
      { label: 'To', value: String(instruction.to ?? '') },
      { label: 'Amount', value: `${String(instruction.amount ?? '')} USDC` },
      { label: 'Expires', value: String(instruction.expires_at ?? order.expires_at ?? '') },
    ];
  }
  return [];
}

export function HoneycoinCorridorPanel() {
  const { token, activeAccount, canMoveMoney } = usePlatform();
  const [direction, setDirection] = useState<'onramp' | 'offramp'>('onramp');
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
              fiat_currency: currency,
              amount: amount.trim(),
              method: method as 'momo' | 'bank' | 'opay',
              country_code: COUNTRY[currency],
            })
          : await quotePlatformOfframp(token, accountId, {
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
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Create failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack spacing={2}>
      <Alert severity="info">
        Honeycoin is the Africa corridor. Settlement is USDC on Base. Bank details are one-time.
        Echo does not auto-pick a rail.
      </Alert>
      {uptime ? (
        <Typography color="text.secondary" sx={{ fontSize: '0.85rem' }}>
          {currency} corridor status · {uptime}
        </Typography>
      ) : null}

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
      <TextField
        label={direction === 'onramp' ? `${currency} amount` : 'USDC amount'}
        value={amount}
        onChange={(event) => setAmount(event.target.value)}
        error={!isValidAmount(amount)}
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

      {error ? <Alert severity="error">{error}</Alert> : null}
      {quote ? (
        <Alert severity="success">
          {quote.fiat_amount} {quote.fiat_currency} ↔ {quote.crypto_amount} {quote.asset}. Expires{' '}
          {new Date(quote.expires_at).toLocaleTimeString()}.
        </Alert>
      ) : null}
      {order ? (
        <Stack spacing={1}>
          <Typography sx={{ fontWeight: 700 }}>Order {order.status}</Typography>
          {instructionLines(order).map((row) => (
            <Typography key={row.label} sx={{ fontSize: '0.9rem' }}>
              <strong>{row.label}.</strong> {row.value}
            </Typography>
          ))}
        </Stack>
      ) : null}

      <Stack direction="row" spacing={1}>
        <Button variant="outlined" onClick={() => void onQuote()} disabled={busy || locked || !isValidAmount(amount)}>
          {busy ? <CircularProgress size={18} /> : 'Quote'}
        </Button>
        <Button variant="contained" onClick={() => void onCreate()} disabled={busy || locked || !quote}>
          Create order
        </Button>
      </Stack>
    </Stack>
  );
}
