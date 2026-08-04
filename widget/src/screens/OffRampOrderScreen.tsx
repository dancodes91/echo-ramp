import { useCallback, useEffect, useState } from 'react';
import { usePlaidLink } from 'react-plaid-link';

import type { ApiClient } from '../api/client.js';
import { emitWidgetEvent } from '../bridge/post-message.js';
import { Alert, Button, Card, Field, KeyValueList, StatusBadge, TextInput } from '../components/ui.js';
import { usePalisadeWallet } from '../hooks/usePalisadeWallet.js';
import { isDemoSession, randomTxHash } from '../lib/demo-defaults.js';
import { activeOrderToResponse } from '../lib/mappers.js';
import { isStubPlaidToken, stubPublicToken } from '../lib/plaid.js';
import {
  buildRlusdPayment,
  buildRlusdTrustSet,
  checkAccountReadiness,
  fundAddressViaFaucet,
  prepareEncodedTransaction,
  resolveWidgetXrplConfig,
  type AccountReadiness,
} from '../lib/xrpl-payment.js';
import type { ClientSession, OrderResponse, QuoteResponse } from '../types.js';

interface OffRampOrderScreenProps {
  api: ApiClient;
  session: ClientSession;
  quote: QuoteResponse | null;
  onRefresh: () => Promise<void>;
}

interface PaymentInstructions {
  order_id: string;
  network: string;
  ws_url: string;
  source_address: string;
  destination: string;
  destination_tag: number | null;
  memo: string | null;
  amount: string;
  currency: string;
  issuer: string;
  asset: string;
  faucet_enabled: boolean;
}

export function OffRampOrderScreen({ api, session, quote, onRefresh }: OffRampOrderScreenProps) {
  const palisade = usePalisadeWallet();
  const [order, setOrder] = useState<OrderResponse | null>(
    session.active_order ? activeOrderToResponse(session.active_order) : null,
  );
  // Manual fallback for external wallets / stub demos.
  const [txHash, setTxHash] = useState(isDemoSession(session) ? randomTxHash() : '');
  const [manualFallback, setManualFallback] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [payoutToken, setPayoutToken] = useState<string | null>(null);
  const [payoutStarted, setPayoutStarted] = useState(false);
  const [bankLinkId, setBankLinkId] = useState<string | null>(null);
  const [bankChecked, setBankChecked] = useState(false);
  const [instructions, setInstructions] = useState<PaymentInstructions | null>(null);
  const [readiness, setReadiness] = useState<AccountReadiness | null>(null);

  const walletId = session.wallets[0]?.id;
  const registeredAddress = session.wallets[0]?.address ?? null;
  const orderFilled = session.state === 'settling' || session.state === 'settled' || order?.status === 'filled';
  const connectedMatches =
    Boolean(palisade.wallet?.Address) &&
    Boolean(registeredAddress) &&
    palisade.wallet!.Address === registeredAddress;
  const canUsePalisade =
    palisade.configured &&
    !palisade.cookiesBlocked &&
    connectedMatches &&
    Boolean(palisade.wallet?.PublicKey) &&
    !manualFallback;

  // Payout needs a linked bank account; off-ramp sessions skip the bank-link
  // step earlier in the flow, so check for one when the payout stage opens.
  useEffect(() => {
    if (!orderFilled) {
      return;
    }
    void api
      .listBankAccounts()
      .then((result) => {
        const linked = result.accounts.find((a) => a.status === 'linked' || a.status === 'active');
        setBankLinkId(linked?.id ?? null);
      })
      .finally(() => setBankChecked(true));
  }, [api, orderFilled]);

  const refreshReadiness = useCallback(
    async (instr: PaymentInstructions, address: string) => {
      const result = await checkAccountReadiness({
        wsUrl: instr.ws_url,
        address,
        currency: instr.currency,
        issuer: instr.issuer,
      });
      setReadiness(result);
      return result;
    },
    [],
  );

  useEffect(() => {
    if (!order || order.tx_hash || !canUsePalisade || !palisade.wallet) {
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const instr = await api.getPaymentInstructions(order.order_id);
        if (cancelled) {
          return;
        }
        setInstructions(instr);
        await refreshReadiness(instr, palisade.wallet!.Address);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load payment instructions');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [api, order, canUsePalisade, palisade.wallet, refreshReadiness]);

  const createOrder = async () => {
    if (!quote) {
      setError('Request a quote first.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const created = await api.createOrder(quote.quote_id);
      setOrder(created);
      emitWidgetEvent({
        type: 'order_submitted',
        sessionId: session.session_id,
        detail: { order_id: created.order_id },
      });
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create order');
    } finally {
      setBusy(false);
    }
  };

  const confirmSend = async (hash: string) => {
    if (!order) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const updated = await api.confirmSend(order.order_id, hash.trim());
      setOrder(updated);
      emitWidgetEvent({
        type: 'step_changed',
        sessionId: session.session_id,
        step: 'order_off_ramp',
        state: session.state,
        detail: { tx_hash: hash.trim(), order_id: order.order_id },
      });
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to confirm send');
    } finally {
      setBusy(false);
    }
  };

  const fundTestWallet = async () => {
    if (!instructions || !palisade.wallet) {
      return;
    }
    const cfg = resolveWidgetXrplConfig({
      network: instructions.network,
      wsUrl: instructions.ws_url,
      currency: instructions.currency,
      issuer: instructions.issuer,
      faucetEnabled: instructions.faucet_enabled,
    });
    if (!cfg.faucetEnabled || !cfg.faucetUrl) {
      setError('Testnet faucet funding is disabled for this network.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await fundAddressViaFaucet({
        faucetUrl: cfg.faucetUrl,
        address: palisade.wallet.Address,
      });
      // Faucet can take a few seconds to appear on validated ledger.
      await new Promise((r) => setTimeout(r, 2500));
      await refreshReadiness(instructions, palisade.wallet.Address);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fund test wallet');
    } finally {
      setBusy(false);
    }
  };

  const approveTrustline = async () => {
    if (!instructions || !palisade.wallet?.PublicKey) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const trustSet = buildRlusdTrustSet({
        account: palisade.wallet.Address,
        publicKey: palisade.wallet.PublicKey,
        currency: instructions.currency,
        issuer: instructions.issuer,
      });
      const { signingPayload } = await prepareEncodedTransaction(instructions.ws_url, trustSet);
      await palisade.submitEncodedTransaction(signingPayload);
      await new Promise((r) => setTimeout(r, 2000));
      await refreshReadiness(instructions, palisade.wallet.Address);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to set RLUSD trust line');
    } finally {
      setBusy(false);
    }
  };

  const approveAndSend = async () => {
    if (!order || !instructions || !palisade.wallet?.PublicKey) {
      return;
    }
    if (palisade.wallet.Address !== instructions.source_address) {
      setError('Connected wallet does not match the registered source wallet for this order.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const payment = buildRlusdPayment({
        account: palisade.wallet.Address,
        publicKey: palisade.wallet.PublicKey,
        destination: instructions.destination,
        amount: instructions.amount,
        currency: instructions.currency,
        issuer: instructions.issuer,
        destinationTag: instructions.destination_tag,
        memo: instructions.memo,
      });
      const { signingPayload } = await prepareEncodedTransaction(instructions.ws_url, payment);
      const approved = await palisade.submitEncodedTransaction(signingPayload);
      const hash = approved.transactionId;
      if (!hash || hash.length < 8) {
        throw new Error('Wallet approved the send but did not return a transaction id.');
      }
      const updated = await api.confirmSend(order.order_id, hash.trim());
      setOrder(updated);
      emitWidgetEvent({
        type: 'step_changed',
        sessionId: session.session_id,
        step: 'order_off_ramp',
        state: session.state,
        detail: { tx_hash: hash.trim(), order_id: order.order_id },
      });
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to approve and send');
    } finally {
      setBusy(false);
    }
  };

  const connectBank = async () => {
    setBusy(true);
    setError(null);
    try {
      const link = await api.initiateBankLink();
      if (isStubPlaidToken(link.link_token)) {
        const completed = await api.completeBankLink(link.link_id, stubPublicToken(link.link_id));
        setBankLinkId(completed.id);
      } else {
        setError('Open your bank connection from the bank link step to continue.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to connect bank');
    } finally {
      setBusy(false);
    }
  };

  const startPayout = async () => {
    if (!order) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const payout = await api.bankPayout(order.order_id, bankLinkId ?? undefined);
      setPayoutStarted(true);
      if (!isStubPlaidToken(payout.link_token)) {
        setPayoutToken(payout.link_token);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start payout');
    } finally {
      setBusy(false);
    }
  };

  const { open, ready } = usePlaidLink({
    token: payoutToken,
    onSuccess: () => {
      void onRefresh();
    },
  });

  const showDeposit = order && !order.tx_hash;
  const submitting = palisade.status === 'submitting';
  const readinessReady = readiness?.status === 'ready';

  return (
    <Card title="Off-ramp settlement">
      <Alert variant="info">
        Off-ramp: you send {session.source_asset} from your confirmed wallet to the programme deposit
        address. Echo does not move funds on your behalf.
      </Alert>
      {!order && quote && walletId && (
        <Button onClick={createOrder} disabled={busy}>
          Accept quote & create order
        </Button>
      )}
      {order && (
        <>
          <KeyValueList
            rows={[
              { label: 'Order status', value: <StatusBadge status={order.status} /> },
              ...(order.compliance_status
                ? [{ label: 'Compliance', value: <StatusBadge status={order.compliance_status} /> }]
                : []),
              ...(session.wallets[0]
                ? [
                    {
                      label: 'Your wallet (send from)',
                      value: <span className="echo-code">{session.wallets[0].address}</span>,
                    },
                  ]
                : []),
              ...(order.programme_deposit_address
                ? [
                    {
                      label: `Send ${session.source_asset} to (programme)`,
                      value: <span className="echo-code">{order.programme_deposit_address}</span>,
                    },
                  ]
                : []),
              ...(order.tx_hash
                ? [{ label: 'Tx hash', value: <span className="echo-code">{order.tx_hash}</span> }]
                : []),
            ]}
          />

          {showDeposit && canUsePalisade && (
            <>
              {readiness?.status === 'needs_activation' || readiness?.status === 'needs_funding' ? (
                <Alert variant="info">
                  This wallet needs a small amount of XRP on {instructions?.network ?? 'testnet'} before
                  it can hold RLUSD or send payments.
                  {readiness.status === 'needs_funding'
                    ? ` Balance ${readiness.balanceXrp} XRP (need ~${readiness.minReserveXrp}).`
                    : ' The account is not activated on the ledger yet.'}
                </Alert>
              ) : null}
              {readiness?.status === 'needs_trustline' ? (
                <Alert variant="info">
                  RLUSD requires a trust line to the issuer before this wallet can send or receive it.
                </Alert>
              ) : null}
              {readiness?.status === 'error' ? (
                <Alert variant="error">{readiness.message}</Alert>
              ) : null}

              {(readiness?.status === 'needs_activation' || readiness?.status === 'needs_funding') &&
                instructions?.faucet_enabled && (
                  <Button onClick={() => void fundTestWallet()} disabled={busy || submitting}>
                    {busy ? 'Funding…' : 'Fund test wallet'}
                  </Button>
                )}

              {readiness?.status === 'needs_trustline' && (
                <Button onClick={() => void approveTrustline()} disabled={busy || submitting}>
                  {submitting || busy ? 'Waiting for passkey…' : 'Approve RLUSD trust line'}
                </Button>
              )}

              {readinessReady && (
                <Button onClick={() => void approveAndSend()} disabled={busy || submitting}>
                  {submitting || busy ? 'Waiting for passkey…' : 'Approve & send with passkey'}
                </Button>
              )}

              {!palisade.wallet && (
                <Button onClick={palisade.connect} disabled={busy}>
                  Reconnect wallet
                </Button>
              )}

              <Button variant="secondary" onClick={() => setManualFallback(true)} disabled={busy}>
                Enter transaction hash manually
              </Button>
            </>
          )}

          {showDeposit && (!canUsePalisade || manualFallback) && (
            <>
              {!canUsePalisade && palisade.configured && !connectedMatches && (
                <Alert variant="info">
                  Connect the same Palisade wallet you registered, or paste the XRPL transaction hash
                  after sending from an external wallet.
                </Alert>
              )}
              {palisade.configured && !connectedMatches && !manualFallback && (
                <Button onClick={palisade.connect} disabled={busy}>
                  {palisade.status === 'connecting' ? 'Waiting for wallet…' : 'Connect passkey wallet'}
                </Button>
              )}
              <Field label="Transaction hash (after you send)">
                <TextInput
                  value={txHash}
                  onChange={(e) => setTxHash(e.target.value)}
                  placeholder="XRPL tx hash"
                />
              </Field>
              <Button
                onClick={() => void confirmSend(txHash)}
                disabled={busy || txHash.trim().length < 8}
              >
                Confirm send
              </Button>
              {manualFallback && canUsePalisade && (
                <Button variant="secondary" onClick={() => setManualFallback(false)} disabled={busy}>
                  Back to passkey send
                </Button>
              )}
            </>
          )}

          {orderFilled && (
            <>
              <Alert variant="info">
                Fiat has been credited to your named account. Authorise the bank transfer to your
                external account.
              </Alert>
              {bankChecked && !bankLinkId && (
                <Button onClick={connectBank} disabled={busy}>
                  {busy ? 'Connecting…' : 'Connect bank for payout'}
                </Button>
              )}
              {bankLinkId && !payoutStarted && (
                <Button onClick={startPayout} disabled={busy}>
                  Start bank payout
                </Button>
              )}
              {payoutStarted && payoutToken && (
                <Button onClick={() => open()} disabled={!ready}>
                  Open payment authorisation
                </Button>
              )}
              {payoutStarted && !payoutToken && (
                <Alert variant="info">
                  Payment authorisation created — the payout completes once your bank confirms the
                  transfer.
                </Alert>
              )}
            </>
          )}
        </>
      )}
      {(error || palisade.error) && (
        <Alert variant="error">{error ?? palisade.error}</Alert>
      )}
    </Card>
  );
}
