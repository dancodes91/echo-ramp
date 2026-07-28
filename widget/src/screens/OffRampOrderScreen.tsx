import { useEffect, useState } from 'react';
import { usePlaidLink } from 'react-plaid-link';

import type { ApiClient } from '../api/client.js';
import { emitWidgetEvent } from '../bridge/post-message.js';
import { Alert, Button, Card, Field, KeyValueList, StatusBadge, TextInput } from '../components/ui.js';
import { isDemoSession, randomTxHash } from '../lib/demo-defaults.js';
import { activeOrderToResponse } from '../lib/mappers.js';
import { isStubPlaidToken, stubPublicToken } from '../lib/plaid.js';
import type { ClientSession, OrderResponse, QuoteResponse } from '../types.js';

interface OffRampOrderScreenProps {
  api: ApiClient;
  session: ClientSession;
  quote: QuoteResponse | null;
  onRefresh: () => Promise<void>;
}

export function OffRampOrderScreen({ api, session, quote, onRefresh }: OffRampOrderScreenProps) {
  const [order, setOrder] = useState<OrderResponse | null>(
    session.active_order ? activeOrderToResponse(session.active_order) : null,
  );
  // Off-ramp accepts any dummy hash in stub mode, so demo sessions prefill one.
  const [txHash, setTxHash] = useState(isDemoSession(session) ? randomTxHash() : '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [payoutToken, setPayoutToken] = useState<string | null>(null);
  const [payoutStarted, setPayoutStarted] = useState(false);
  const [bankLinkId, setBankLinkId] = useState<string | null>(null);
  const [bankChecked, setBankChecked] = useState(false);

  const walletId = session.wallets[0]?.id;
  const orderFilled = session.state === 'order_filled' || order?.status === 'filled';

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

  const confirmSend = async () => {
    if (!order) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const updated = await api.confirmSend(order.order_id, txHash.trim());
      setOrder(updated);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to confirm send');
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
        // Stub adapter: complete the link directly, no Plaid UI available.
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
          {showDeposit && (
            <>
              <Field label="Transaction hash (after you send)">
                <TextInput value={txHash} onChange={(e) => setTxHash(e.target.value)} placeholder="XRPL tx hash" />
              </Field>
              <Button onClick={confirmSend} disabled={busy || txHash.length < 8}>
                Confirm send
              </Button>
            </>
          )}
          {orderFilled && (
            <>
              <Alert variant="info">
                Fiat has been credited to your named account. Authorise the bank transfer to your external account.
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
                  Payment authorisation created — the payout completes once your bank confirms the transfer.
                </Alert>
              )}
            </>
          )}
        </>
      )}
      {error && <Alert variant="error">{error}</Alert>}
    </Card>
  );
}
