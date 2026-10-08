import { encodeFunctionData, erc20Abi } from 'viem';
import { useEffect, useState } from 'react';

import type { ApiClient } from '../../api/client.js';
import type { CorridorKyc, RailOrder, RailQuote } from '../../api/rails-types.js';
import { emitWidgetEvent } from '../../bridge/post-message.js';
import { Alert, Button, Card, ConfirmDialog, Field, Select, TextInput } from '../../components/ui.js';
import { useRailOrderPoll } from '../../hooks/useRailOrderPoll.js';
import { chainIdFromCaip2, decimalToBaseUnits, isValidAmount } from '../../lib/amount.js';
import { idempotencyKeyForAttempt } from '../../lib/idempotency-attempt.js';
import { openHostedUrl } from '../../lib/hosted.js';
import { readLastUsed, writeLastUsed } from '../../lib/lastUsed.js';
import { isPrivyConfigured } from '../../lib/privy/env.js';
import { useEchoPrivyWallet } from '../../lib/privy/useEchoPrivyWallet.js';
import { InstructionCard } from './InstructionCard.js';
import { QuoteCard, quoteExpired } from './QuoteCard.js';

export function OnMetaScreen({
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
  if (isPrivyConfigured()) {
    return (
      <OnMetaWithWallet
        api={api}
        accountId={accountId}
        direction={direction}
        settlementDetail={settlementDetail}
        onOrder={onOrder}
      />
    );
  }
  return (
    <OnMetaForm
      api={api}
      accountId={accountId}
      direction={direction}
      sendErc20={null}
      settlementDetail={settlementDetail}
      onOrder={onOrder}
    />
  );
}

function OnMetaWithWallet({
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
  const wallet = useEchoPrivyWallet();
  const sendErc20 = async (input: {
    tokenAddress: string;
    to: string;
    amount: string;
    decimals: number;
    chain: string;
  }) => {
    const units = decimalToBaseUnits(input.amount, input.decimals);
    const chainId = chainIdFromCaip2(input.chain);
    const result = await wallet.sendTransaction({
      to: input.tokenAddress as `0x${string}`,
      data: encodeFunctionData({
        abi: erc20Abi,
        functionName: 'transfer',
        args: [input.to as `0x${string}`, units],
      }),
      ...(chainId ? { chainId } : {}),
    });
    return typeof result === 'string' ? result : String((result as { hash?: string }).hash ?? result);
  };
  return (
    <OnMetaForm
      api={api}
      accountId={accountId}
      direction={direction}
      sendErc20={sendErc20}
      settlementDetail={settlementDetail}
      onOrder={onOrder}
    />
  );
}

function OnMetaForm({
  api,
  accountId,
  direction,
  sendErc20,
  settlementDetail,
  onOrder,
}: {
  api: ApiClient;
  accountId: string;
  direction: 'onramp' | 'offramp';
  sendErc20: ((input: {
    tokenAddress: string;
    to: string;
    amount: string;
    decimals: number;
    chain: string;
  }) => Promise<string>) | null;
  settlementDetail?: Record<string, unknown>;
  onOrder?: (order: RailOrder) => void;
}) {
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<'INR_UPI' | 'INR_IMPS'>('INR_UPI');
  const [email, setEmail] = useState('');
  const [utr, setUtr] = useState('');
  const [txHash, setTxHash] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [ifsc, setIfsc] = useState('');
  const [upiId, setUpiId] = useState('');
  const [kyc, setKyc] = useState<CorridorKyc | null>(null);
  const [quote, setQuote] = useState<RailQuote | null>(null);
  const [order, setOrder] = useState<RailOrder | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sendConfirmOpen, setSendConfirmOpen] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const live = useRailOrderPoll(api, accountId, order);
  const current = live ?? order;

  useEffect(() => {
    const saved = readLastUsed(accountId, 'onmeta', {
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
    writeLastUsed(accountId, 'onmeta', {
      amount,
      method,
      email,
      accountNumber,
      ifsc,
      upiId,
    });
  }, [accountId, amount, method, email, accountNumber, ifsc, upiId, hydrated]);

  useEffect(() => {
    if (current) {
      onOrder?.(current);
    }
  }, [current, onOrder]);

  useEffect(() => {
    void api
      .getOnmetaKyc(accountId)
      .then((next) => {
        setKyc(next);
        if (next.email) {
          setEmail(next.email);
        }
      })
      .catch(() => setKyc(null));
  }, [api, accountId]);

  const onStartKyc = async () => {
    if (!email.trim()) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const next = await api.startOnmetaKyc(accountId, {
        email: email.trim(),
        redirect_url: window.location.href,
      });
      setKyc(next);
      emitWidgetEvent({ type: 'kyc_started', detail: { provider: 'onmeta' } });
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
      const next = await api.quoteOnmeta(accountId, {
        direction,
        amount: amount.trim(),
        method: direction === 'onramp' ? method : undefined,
      });
      setQuote(next);
      emitWidgetEvent({ type: 'quote_ready', detail: { provider: 'onmeta', quote_id: next.id } });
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
      const next = await api.createOnmetaOrder(accountId, {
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
      emitWidgetEvent({ type: 'order_submitted', detail: { provider: 'onmeta', order_id: next.id, settlement: settlementDetail } });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Create failed');
    } finally {
      setBusy(false);
    }
  };

  const onSend = async () => {
    if (!current || !sendErc20) {
      return;
    }
    const instruction = current.instruction;
    if (instruction.kind !== 'evm_erc20') {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const hash = await sendErc20({
        tokenAddress: String(instruction.token_address ?? ''),
        to: String(instruction.to ?? ''),
        amount: String(instruction.amount ?? ''),
        decimals: typeof instruction.decimals === 'number' ? instruction.decimals : 6,
        chain: String(instruction.chain ?? current.chain),
      });
      setTxHash(hash);
      setOrder(await api.submitOnmetaTxHash(accountId, current.id, hash));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Send failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="OnMeta · India">
      <Alert variant="info">
        Buy quotes last 60s; sell quotes last 30s. Submit the UTR within 3 hours. Link bank/UPI and
        wait for penny-drop SUCCESS before creating an order.
      </Alert>
      <p className="echo-muted">KYC · {kyc?.status ?? 'not_started'}</p>
      <Field label="Email for OnMeta KYC">
        <TextInput value={email} onChange={(event) => setEmail(event.target.value)} />
      </Field>
      <Button variant="secondary" onClick={() => void onStartKyc()} disabled={busy || !email.trim()}>
        Start KYC
      </Button>
      {kyc?.hosted_url ? (
        <Button variant="secondary" onClick={() => kyc.hosted_url && openHostedUrl(kyc.hosted_url)}>
          Open KYC
        </Button>
      ) : null}
      {direction === 'onramp' ? (
        <Field label="Method">
          <Select value={method} onChange={(event) => setMethod(event.target.value as 'INR_UPI' | 'INR_IMPS')}>
            <option value="INR_UPI">UPI</option>
            <option value="INR_IMPS">IMPS</option>
          </Select>
        </Field>
      ) : null}
      <Field label={direction === 'onramp' ? 'INR amount' : 'USDC amount'}>
        <TextInput value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="decimal" />
      </Field>
      <Field label="Bank account number">
        <TextInput value={accountNumber} onChange={(event) => setAccountNumber(event.target.value)} />
      </Field>
      <Field label="IFSC">
        <TextInput value={ifsc} onChange={(event) => setIfsc(event.target.value)} />
      </Field>
      <Button
        variant="secondary"
        onClick={() => void api.linkOnmetaBank(accountId, { account_number: accountNumber.trim(), ifsc: ifsc.trim() })}
        disabled={busy || !accountNumber.trim() || !ifsc.trim()}
      >
        Link bank
      </Button>
      {direction === 'onramp' && method === 'INR_UPI' ? (
        <>
          <Field label="UPI ID">
            <TextInput value={upiId} onChange={(event) => setUpiId(event.target.value)} />
          </Field>
          <Button
            variant="secondary"
            onClick={() => void api.linkOnmetaUpi(accountId, { upi_id: upiId.trim() })}
            disabled={busy || !upiId.trim()}
          >
            Link UPI
          </Button>
        </>
      ) : null}
      {error ? <Alert variant="error">{error}</Alert> : null}
      {quote ? <QuoteCard quote={quote} /> : null}
      {current ? (
        <InstructionCard
          instruction={current.instruction}
          extra={
            <>
              {current.instruction.requires_utr ? (
                <>
                  <Field label="UTR after payment">
                    <TextInput value={utr} onChange={(event) => setUtr(event.target.value)} />
                  </Field>
                  <Button
                    variant="secondary"
                    onClick={() =>
                      void api.submitOnmetaUtr(accountId, current.id, utr.trim()).then(setOrder)
                    }
                    disabled={busy || !utr.trim()}
                  >
                    Submit UTR
                  </Button>
                </>
              ) : null}
              {current.instruction.requires_tx_hash || current.instruction.kind === 'evm_erc20' ? (
                <>
                  <Button onClick={() => setSendConfirmOpen(true)} disabled={busy || !sendErc20}>
                    Send USDC from wallet
                  </Button>
                  <Field label="Transaction hash">
                    <TextInput value={txHash} onChange={(event) => setTxHash(event.target.value)} />
                  </Field>
                  <Button
                    variant="secondary"
                    onClick={() =>
                      void api.submitOnmetaTxHash(accountId, current.id, txHash.trim()).then(setOrder)
                    }
                    disabled={busy || !txHash.trim()}
                  >
                    Submit tx hash
                  </Button>
                </>
              ) : null}
            </>
          }
        />
      ) : null}
      <div className="echo-btn-stack">
        <Button variant="secondary" onClick={() => void onQuote()} disabled={busy || !isValidAmount(amount)}>
          Quote
        </Button>
        <Button onClick={() => setConfirmOpen(true)} disabled={busy || !quote || quoteExpired(quote)}>
          Create order
        </Button>
      </div>
      <ConfirmDialog
        open={confirmOpen}
        busy={busy}
        confirmLabel="Create order"
        rows={[
          { label: 'Rail', value: 'OnMeta' },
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
      <ConfirmDialog
        open={sendConfirmOpen}
        busy={busy}
        confirmLabel="Send USDC"
        rows={[
          { label: 'Rail', value: 'OnMeta' },
          { label: 'Action', value: 'Send USDC from wallet' },
        ]}
        onClose={() => setSendConfirmOpen(false)}
        onConfirm={() => {
          setSendConfirmOpen(false);
          void onSend();
        }}
      />
    </Card>
  );
}
