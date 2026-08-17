import { useState } from 'react';

import type { ApiClient } from '../api/client.js';
import { emitWidgetEvent } from '../bridge/post-message.js';
import { Alert, Button, Card, KeyValueList, StatusBadge } from '../components/ui.js';
import { useQuoteCountdown } from '../hooks/useSessionPoll.js';
import { formatAmount } from '../lib/format.js';
import { activeQuoteToResponse } from '../lib/mappers.js';
import type { ClientSession, QuoteResponse } from '../types.js';
import { ActiveAccountBanner } from '../components/ActiveAccount.js';

interface QuoteScreenProps {
  api: ApiClient;
  session: ClientSession;
  accountName?: string | null;
  onQuoteReady: (quote: QuoteResponse) => void;
}

export function QuoteScreen({ api, session, accountName, onQuoteReady }: QuoteScreenProps) {
  const [quote, setQuote] = useState<QuoteResponse | null>(
    session.active_quote ? activeQuoteToResponse(session.active_quote) : null,
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { expired, label } = useQuoteCountdown(quote?.expires_at ?? null);

  const requestQuote = async () => {
    setBusy(true);
    setError(null);
    try {
      const existing = await api.getLatestQuote();
      const result =
        existing ??
        (await api.requestQuote({
          fiat_amount: session.amount ?? undefined,
        }));
      setQuote(result);
      emitWidgetEvent({
        type: 'quote_ready',
        sessionId: session.session_id,
        detail: { quote_id: result.quote_id },
      });
      onQuoteReady(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to get quote');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Programme quote">
      <ActiveAccountBanner name={accountName ?? null} />
      <Alert variant="info">
        Quotes are indicative and expire quickly. Compliance screening applies before settlement.
      </Alert>
      {quote ? (
        <KeyValueList
          rows={[
            {
              label: 'You pay / receive',
              value: (
                <>
                  {formatAmount(quote.fiat_amount)} {session.currency ?? 'USD'}
                </>
              ),
            },
            {
              label: 'Crypto amount',
              value: (
                <>
                  {formatAmount(quote.crypto_amount, { crypto: true })}{' '}
                  {session.direction === 'on_ramp' ? session.target_asset : session.source_asset}
                </>
              ),
            },
            { label: 'Desk rate', value: quote.desk_rate },
            { label: 'Expires in', value: label },
            { label: 'Status', value: <StatusBadge status={quote.status} /> },
          ]}
        />
      ) : (
        <p className="echo-muted">Request a quote to continue.</p>
      )}
      {expired && <Alert variant="error">Quote expired — request a new one.</Alert>}
      {error && <Alert variant="error">{error}</Alert>}
      <Button onClick={requestQuote} disabled={busy}>
        {busy ? 'Requesting…' : quote ? 'Refresh quote' : 'Get quote'}
      </Button>
    </Card>
  );
}
