import { useEffect, useState } from 'react';
import { usePlaidLink } from 'react-plaid-link';

import type { ApiClient } from '../api/client.js';
import { emitWidgetEvent } from '../bridge/post-message.js';
import { Alert, Button, Card } from '../components/ui.js';
import { isStubPlaidToken } from '../lib/plaid.js';
import type { ClientSession, QuoteResponse } from '../types.js';

interface OnRampOrderScreenProps {
  api: ApiClient;
  session: ClientSession;
  quote: QuoteResponse | null;
  onRefresh: () => Promise<void>;
}

export function OnRampOrderScreen({ api, session, quote, onRefresh }: OnRampOrderScreenProps) {
  const [paymentToken, setPaymentToken] = useState<string | null>(null);
  const [paymentStarted, setPaymentStarted] = useState(false);
  const [bankLinkId, setBankLinkId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const walletId = session.wallets[0]?.id;

  useEffect(() => {
    void api.listBankAccounts().then((result) => {
      const linked = result.accounts.find((a) => a.status === 'linked' || a.status === 'active');
      if (linked) {
        setBankLinkId(linked.id);
      }
    });
  }, [api]);

  const acceptQuote = async () => {
    if (!quote || !walletId) {
      setError('Quote and destination wallet are required.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await api.acceptQuote(quote.quote_id, {
        wallet_id: walletId,
        ...(bankLinkId ? { bank_link_id: bankLinkId } : {}),
      });
      const token = (result.link_token as string) ?? null;
      setPaymentStarted(true);
      if (!isStubPlaidToken(token)) {
        setPaymentToken(token);
      }
      emitWidgetEvent({
        type: 'order_submitted',
        sessionId: session.session_id,
        detail: { quote_id: quote.quote_id },
      });
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to accept quote');
    } finally {
      setBusy(false);
    }
  };

  const { open, ready } = usePlaidLink({
    token: paymentToken,
    onSuccess: () => {
      void onRefresh();
    },
  });

  const waiting =
    session.state === 'funding_pending' ||
    session.state === 'settling' ||
    session.state === 'funded' ||
    session.state === 'screening' ||
    session.state === 'converting' ||
    session.state === 'converted';

  return (
    <Card title="On-ramp settlement">
      <Alert variant="info">
        Authorise a bank payment from your linked account. RLUSD will be sent to your wallet after programme
        compliance clears.
      </Alert>
      {quote && !paymentStarted && session.state !== 'completed' && (
        <Button onClick={acceptQuote} disabled={busy || !walletId}>
          Accept quote & authorise payment
        </Button>
      )}
      {paymentToken && session.state !== 'completed' && (
        <Button onClick={() => open()} disabled={!ready}>
          Open Plaid payment
        </Button>
      )}
      {paymentStarted && !paymentToken && !waiting && session.state !== 'completed' && (
        <Alert variant="info">
          Payment authorisation created — the order proceeds once your bank confirms the funding transfer.
        </Alert>
      )}
      {waiting && (
        <Alert variant="info">
          Payment received — awaiting compliance and on-chain settlement. This may take time for large tickets.
        </Alert>
      )}
      {session.active_order?.tx_hash && (
        <p className="echo-muted">
          Outbound tx: <span className="echo-code">{session.active_order.tx_hash}</span>
        </p>
      )}
      {error && <Alert variant="error">{error}</Alert>}
    </Card>
  );
}
