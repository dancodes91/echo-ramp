import { useEffect, useState } from 'react';

import type { ApiClient } from '../../api/client.js';
import type { RailOrder, RailQuote } from '../../api/rails-types.js';
import { emitWidgetEvent } from '../../bridge/post-message.js';
import { Alert, Button, Card, ConfirmDialog, Field, Select, TextInput } from '../../components/ui.js';
import { useRailOrderPoll } from '../../hooks/useRailOrderPoll.js';
import { isValidAmount } from '../../lib/amount.js';
import { InstructionCard } from './InstructionCard.js';

const FIATS = ['KES', 'NGN', 'UGX', 'GHS'] as const;
const COUNTRY: Record<(typeof FIATS)[number], string> = {
  KES: 'KE',
  NGN: 'NG',
  UGX: 'UG',
  GHS: 'GH',
};

export function HoneycoinScreen({
  api,
  accountId,
  direction,
  settlementDetail,
  onOrder,
}: {
  api: ApiClient;
  accountId: string;
  direction: 'onramp' | 'offramp';
  settlementDetail?: Record<string, unknown>;
  onOrder?: (order: RailOrder) => void;
}) {
  const [currency, setCurrency] = useState<(typeof FIATS)[number]>('KES');
  const [method, setMethod] = useState('momo');
  const [amount, setAmount] = useState(direction === 'onramp' ? '5000' : '50');
  const [phone, setPhone] = useState('');
  const [operatorId, setOperatorId] = useState('mpesa');
  const [email, setEmail] = useState('');
  const [accountName, setAccountName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [bankCode, setBankCode] = useState('');
  const [banks, setBanks] = useState<Array<{ code: string; name: string }>>([]);
  const [operators, setOperators] = useState<Array<{ id: string; name: string }>>([]);
  const [quote, setQuote] = useState<RailQuote | null>(null);
  const [order, setOrder] = useState<RailOrder | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const live = useRailOrderPoll(api, accountId, order);

  useEffect(() => {
    const current = live ?? order;
    if (current) {
      onOrder?.(current);
    }
  }, [live, order, onOrder]);

  useEffect(() => {
    const country = COUNTRY[currency];
    void api.listHoneycoinBanks(accountId, country).then((result) => setBanks(result.banks)).catch(() => setBanks([]));
    void api
      .listHoneycoinOperators(accountId, currency)
      .then((result) => {
        setOperators(result.operators);
        if (result.operators[0]) {
          setOperatorId(result.operators[0].id);
        }
      })
      .catch(() => setOperators([]));
  }, [api, accountId, currency]);

  const onQuote = async () => {
    if (!isValidAmount(amount)) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const next =
        direction === 'onramp'
          ? await api.quoteOnramp(accountId, {
              provider: 'honeycoin',
              fiat_currency: currency,
              amount: amount.trim(),
              method,
              country_code: COUNTRY[currency],
            })
          : await api.quoteOfframp(accountId, {
              provider: 'honeycoin',
              fiat_currency: currency,
              amount: amount.trim(),
              method,
              country_code: COUNTRY[currency],
            });
      setQuote(next);
      emitWidgetEvent({ type: 'quote_ready', detail: { provider: 'honeycoin', quote_id: next.id } });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Quote failed');
    } finally {
      setBusy(false);
    }
  };

  const onCreate = async () => {
    if (!quote) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const next =
        direction === 'onramp'
          ? await api.createOnrampOrder(accountId, {
              quote_id: quote.id,
              idempotency_key: crypto.randomUUID(),
              charge_details: {
                phone_number: method === 'momo' ? phone : undefined,
                momo_operator_id: method === 'momo' ? operatorId : undefined,
                email: method !== 'momo' ? email : undefined,
              },
            })
          : await api.createOfframpOrder(accountId, {
              quote_id: quote.id,
              idempotency_key: crypto.randomUUID(),
              payout_method: {
                account_name: accountName,
                account_number: accountNumber,
                code: method === 'bank' || method === 'momo' ? bankCode || operatorId : undefined,
              },
            });
      setOrder(next);
      emitWidgetEvent({
        type: 'order_submitted',
        detail: { provider: 'honeycoin', order_id: next.id, settlement: settlementDetail },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Create failed');
    } finally {
      setBusy(false);
    }
  };

  const current = live ?? order;

  return (
    <Card title="Honeycoin · Africa">
      <Alert variant="info">Settlement is USDC on Base. Bank details are one-time.</Alert>
      <Field label="Currency">
        <Select value={currency} onChange={(event) => setCurrency(event.target.value as (typeof FIATS)[number])}>
          {FIATS.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Method">
        <Select value={method} onChange={(event) => setMethod(event.target.value)}>
          {(direction === 'onramp' ? ['momo', 'bank', 'opay'] : ['momo', 'bank']).map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={direction === 'onramp' ? `${currency} amount` : 'USDC amount'}>
        <TextInput value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="decimal" />
      </Field>
      {direction === 'onramp' && method === 'momo' ? (
        <>
          <Field label="Phone (country code, no +)">
            <TextInput value={phone} onChange={(event) => setPhone(event.target.value)} />
          </Field>
          <Field label="Operator">
            <Select value={operatorId} onChange={(event) => setOperatorId(event.target.value)}>
              {(operators.length ? operators : [{ id: 'mpesa', name: 'M-Pesa' }]).map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </Select>
          </Field>
        </>
      ) : null}
      {direction === 'onramp' && method !== 'momo' ? (
        <Field label="Email">
          <TextInput value={email} onChange={(event) => setEmail(event.target.value)} />
        </Field>
      ) : null}
      {direction === 'offramp' ? (
        <>
          <Field label="Account name">
            <TextInput value={accountName} onChange={(event) => setAccountName(event.target.value)} />
          </Field>
          <Field label={method === 'momo' ? 'Phone' : 'Account number'}>
            <TextInput value={accountNumber} onChange={(event) => setAccountNumber(event.target.value)} />
          </Field>
          {method === 'bank' ? (
            <Field label="Bank">
              <Select value={bankCode} onChange={(event) => setBankCode(event.target.value)}>
                <option value="">Select a bank</option>
                {banks.map((bank) => (
                  <option key={bank.code} value={bank.code}>
                    {bank.name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
        </>
      ) : null}
      {error ? <Alert variant="error">{error}</Alert> : null}
      {quote ? (
        <Alert variant="success">
          {quote.fiat_amount} {quote.fiat_currency} ↔ {quote.crypto_amount} {quote.asset}
        </Alert>
      ) : null}
      {current ? <InstructionCard instruction={current.instruction} /> : null}
      <div className="echo-btn-stack">
        <Button variant="secondary" onClick={() => void onQuote()} disabled={busy || !isValidAmount(amount)}>
          Quote
        </Button>
        <Button onClick={() => setConfirmOpen(true)} disabled={busy || !quote}>
          Create order
        </Button>
      </div>
      <ConfirmDialog
        open={confirmOpen}
        busy={busy}
        confirmLabel="Create order"
        rows={[
          { label: 'Rail', value: 'Honeycoin' },
          { label: 'Amount', value: amount },
          { label: 'Currency', value: currency },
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
    </Card>
  );
}
