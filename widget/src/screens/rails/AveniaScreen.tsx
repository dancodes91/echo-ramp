import { useEffect, useState } from 'react';

import type { ApiClient } from '../../api/client.js';
import type { CorridorKyc, RailOrder, RailQuote } from '../../api/rails-types.js';
import { emitWidgetEvent } from '../../bridge/post-message.js';
import { Alert, Button, Card, ConfirmDialog, Field, TextInput } from '../../components/ui.js';
import { useRailOrderPoll } from '../../hooks/useRailOrderPoll.js';
import { isValidAmount } from '../../lib/amount.js';
import { idempotencyKeyForAttempt } from '../../lib/idempotency-attempt.js';
import { openHostedUrl } from '../../lib/hosted.js';
import { readLastUsed, writeLastUsed } from '../../lib/lastUsed.js';
import { permitNonce, splitEip2612Signature } from '../../lib/permit.js';
import { isPrivyConfigured } from '../../lib/privy/env.js';
import { useEchoPrivyWallet } from '../../lib/privy/useEchoPrivyWallet.js';
import { InstructionCard } from './InstructionCard.js';
import { QuoteCard, quoteExpired } from './QuoteCard.js';

export function AveniaScreen({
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
  if (direction === 'offramp' && isPrivyConfigured()) {
    return (
      <AveniaOfframpWithPermit
        api={api}
        accountId={accountId}
        settlementDetail={settlementDetail}
        onOrder={onOrder}
      />
    );
  }
  return (
    <AveniaForm
      api={api}
      accountId={accountId}
      direction={direction}
      signPermit={null}
      settlementDetail={settlementDetail}
      onOrder={onOrder}
    />
  );
}

function AveniaOfframpWithPermit({
  api,
  accountId,
  settlementDetail,
  onOrder,
}: {
  api: ApiClient;
  accountId: string;
  settlementDetail?: Record<string, unknown>;
  onOrder?: (order: RailOrder) => void;
}) {
  const privy = useEchoPrivyWallet();
  const signPermit = async (typedData: Record<string, unknown>) => {
    const result = await privy.signTypedData(typedData as never);
    const signature = typeof result === 'string' ? result : String((result as { signature?: string }).signature ?? '');
    return splitEip2612Signature(signature);
  };
  return (
    <AveniaForm
      api={api}
      accountId={accountId}
      direction="offramp"
      signPermit={signPermit}
      settlementDetail={settlementDetail}
      onOrder={onOrder}
    />
  );
}

function AveniaForm({
  api,
  accountId,
  direction,
  signPermit,
  settlementDetail,
  onOrder,
}: {
  api: ApiClient;
  accountId: string;
  direction: 'onramp' | 'offramp';
  signPermit: ((typedData: Record<string, unknown>) => Promise<{ r: string; s: string; v: number }>) | null;
  settlementDetail?: Record<string, unknown>;
  onOrder?: (order: RailOrder) => void;
}) {
  const [amount, setAmount] = useState('');
  const [pixKey, setPixKey] = useState('');
  const [kyc, setKyc] = useState<CorridorKyc | null>(null);
  const [quote, setQuote] = useState<RailQuote | null>(null);
  const [order, setOrder] = useState<RailOrder | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const live = useRailOrderPoll(api, accountId, order);

  useEffect(() => {
    const saved = readLastUsed(accountId, 'avenia', { amount: '', pixKey: '' });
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
    writeLastUsed(accountId, 'avenia', { amount, pixKey });
  }, [accountId, amount, pixKey, hydrated]);

  useEffect(() => {
    const current = live ?? order;
    if (current) {
      onOrder?.(current);
    }
  }, [live, order, onOrder]);

  useEffect(() => {
    void api.getAveniaKyc(accountId).then(setKyc).catch(() => setKyc(null));
  }, [api, accountId]);

  const onStartKyc = async () => {
    setBusy(true);
    setError(null);
    try {
      const next = await api.startAveniaKyc(accountId, window.location.href);
      setKyc(next);
      emitWidgetEvent({ type: 'kyc_started', detail: { provider: 'avenia' } });
      if (next.hosted_url) {
        openHostedUrl(next.hosted_url);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'KYC start failed');
    } finally {
      setBusy(false);
    }
  };

  const onQuote = async () => {
    if (!isValidAmount(amount)) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const next = await api.quoteAvenia(accountId, { direction, amount: amount.trim() });
      setQuote(next);
      emitWidgetEvent({ type: 'quote_ready', detail: { provider: 'avenia', quote_id: next.id } });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Quote failed');
    } finally {
      setBusy(false);
    }
  };

  const onCreate = async () => {
    if (!quote || order) {
      return;
    }
    const idempotencyKey = idempotencyKeyForAttempt(
      JSON.stringify({ quote: quote.id, direction, pixKey: pixKey.trim() }),
    );
    setBusy(true);
    setError(null);
    try {
      let permit: { r: string; s: string; v: number; nonce: number; deadline: number } | undefined;
      if (direction === 'offramp') {
        const typedData = quote.permit?.typed_data;
        if (!typedData || !signPermit) {
          throw new Error('A live wallet signature is required for Avenia cash-out. Stub permits are not sent.');
        }
        const split = await signPermit(typedData);
        permit = {
          ...split,
          nonce: permitNonce(typedData),
          deadline: quote.permit?.deadline ?? Math.floor(Date.now() / 1000) + 600,
        };
      }
      const next = await api.createAveniaOrder(accountId, {
        quote_id: quote.id,
        idempotency_key: idempotencyKey,
        pix_key: direction === 'offramp' ? pixKey.trim() : undefined,
        permit,
      });
      setOrder(next);
      emitWidgetEvent({ type: 'order_submitted', detail: { provider: 'avenia', order_id: next.id, settlement: settlementDetail } });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Create failed');
    } finally {
      setBusy(false);
    }
  };

  const current = live ?? order;
  const expired = quoteExpired(quote);

  return (
    <Card title="Avenia · Brazil PIX">
      <Alert variant="info">Quotes last 15 seconds. Settlement is USDC on Base.</Alert>
      <p className="echo-muted">KYC · {kyc?.status ?? 'not_started'}</p>
      <div className="echo-btn-stack">
        {kyc?.status === 'approved' ? (
          <Alert variant="success">Ready for PIX.</Alert>
        ) : kyc?.hosted_url ? (
          <Button variant="secondary" onClick={() => kyc.hosted_url && openHostedUrl(kyc.hosted_url)}>
            Continue hosted KYC
          </Button>
        ) : (
          <Button variant="secondary" onClick={() => void onStartKyc()} disabled={busy}>
            Start KYC
          </Button>
        )}
      </div>
      <Field label={direction === 'onramp' ? 'BRL amount' : 'USDC amount'}>
        <TextInput value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="decimal" />
      </Field>
      {direction === 'offramp' ? (
        <Field label="PIX key">
          <TextInput value={pixKey} onChange={(event) => setPixKey(event.target.value)} />
        </Field>
      ) : null}
      {error ? <Alert variant="error">{error}</Alert> : null}
      {quote ? <QuoteCard quote={quote} /> : null}
      {current ? <InstructionCard instruction={current.instruction} /> : null}
      <div className="echo-btn-stack">
        <Button variant="secondary" onClick={() => void onQuote()} disabled={busy || !isValidAmount(amount)}>
          Quote
        </Button>
        <Button
          onClick={() => setConfirmOpen(true)}
          disabled={busy || !quote || expired || (direction === 'offramp' && !pixKey.trim())}
        >
          Create order
        </Button>
      </div>
      <ConfirmDialog
        open={confirmOpen}
        busy={busy}
        confirmLabel="Create order"
        rows={[
          { label: 'Rail', value: 'Avenia' },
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
    </Card>
  );
}
