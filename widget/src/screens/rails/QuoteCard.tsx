import { useEffect, useState } from 'react';

import type { RailQuote } from '../../api/rails-types.js';

function secondsLeft(expiresAt: string): number {
  const ms = new Date(expiresAt).getTime() - Date.now();
  return Math.max(0, Math.ceil(ms / 1000));
}

export function quoteExpired(quote: RailQuote | null): boolean {
  if (!quote) {
    return true;
  }
  return secondsLeft(quote.expires_at) <= 0;
}

export function QuoteCard({ quote }: { quote: RailQuote }) {
  const [left, setLeft] = useState(() => secondsLeft(quote.expires_at));

  useEffect(() => {
    setLeft(secondsLeft(quote.expires_at));
    const id = window.setInterval(() => setLeft(secondsLeft(quote.expires_at)), 250);
    return () => window.clearInterval(id);
  }, [quote.expires_at, quote.id]);

  const expired = left <= 0;
  const youSend =
    quote.direction === 'offramp'
      ? `${quote.crypto_amount} ${quote.asset}`
      : `${quote.fiat_amount} ${quote.fiat_currency}`;
  const theyReceive =
    quote.direction === 'offramp'
      ? `${quote.fiat_amount} ${quote.fiat_currency}`
      : `${quote.crypto_amount} ${quote.asset}`;

  return (
    <div className={`echo-quote${expired ? ' echo-quote--expired' : ''}`}>
      <div className="echo-quote__head">
        <strong>Quote</strong>
        <span>{expired ? 'Expired — get a new quote' : `Expires in ${left}s`}</span>
      </div>
      <p>
        <span className="echo-muted">You send</span>
        <strong>{youSend}</strong>
      </p>
      <p>
        <span className="echo-muted">They receive</span>
        <strong>{theyReceive}</strong>
      </p>
      <p>
        <span className="echo-muted">FX</span>
        <strong>
          {quote.rate_numerator} / {quote.rate_denominator}
        </strong>
      </p>
      <p>
        <span className="echo-muted">Fee</span>
        <strong>Included in the quote</strong>
      </p>
    </div>
  );
}
