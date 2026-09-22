import { useEffect, useState } from 'react';

import type { ApiClient } from '../../api/client.js';
import type { RailOption } from '../../api/rails-types.js';
import { Alert, Button, Card, Field, StatusBadge, TextInput } from '../../components/ui.js';
import { emitWidgetEvent } from '../../bridge/post-message.js';
import { isValidAmount } from '../../lib/amount.js';
import { isComingSoonRail } from '../../lib/journey.js';

export function RailPickerScreen({
  api,
  accountId,
  direction,
  initialAmount,
  initialCurrency,
  onChoose,
}: {
  api: ApiClient;
  accountId: string;
  direction: 'onramp' | 'offramp';
  initialAmount?: string;
  initialCurrency?: string;
  onChoose: (rail: RailOption) => void;
}) {
  const [amount, setAmount] = useState(initialAmount ?? (direction === 'onramp' ? '500' : '10'));
  const [currency, setCurrency] = useState(initialCurrency ?? '');
  const [rails, setRails] = useState<RailOption[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async (compare: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const result = await api.listRails(accountId, {
        direction,
        amount: compare && isValidAmount(amount) ? amount.trim() : undefined,
        fiat_currency: currency.trim() || undefined,
      });
      setRails(result.rails);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load rails');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void load(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId, direction]);

  return (
    <Card title="Choose a rail">
      <Alert variant="info">You pick the rail. Rheza never auto-routes.</Alert>
      <Field label={direction === 'onramp' ? 'Fiat amount' : 'USDC amount'}>
        <TextInput value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="decimal" />
      </Field>
      <Field label="Fiat currency">
        <TextInput
          value={currency}
          placeholder="KES / BRL / INR / USD"
          onChange={(event) => setCurrency(event.target.value.toUpperCase())}
        />
      </Field>
      <Button onClick={() => void load(true)} disabled={busy || !isValidAmount(amount)} variant="secondary">
        {busy ? 'Loading…' : 'Compare quotes'}
      </Button>
      {error ? <Alert variant="error">{error}</Alert> : null}
      {rails.length === 0 && !busy ? (
        <Alert variant="info">No rails listed. Retry if this stays empty.</Alert>
      ) : null}
      <div className="echo-rail-list">
        {rails.map((rail) => {
          const comingSoon = isComingSoonRail(rail.provider);
          const canUse = rail.selectable && !comingSoon;
          return (
            <article key={`${rail.provider}:${rail.capability}`} className="echo-rail-card">
              <header>
                <strong>
                  {rail.display_name} · {rail.region}
                </strong>
                <StatusBadge status={rail.connection_status} />
              </header>
              <p className="echo-muted">
                Fee band · {rail.fee_band} · {rail.settlement_hint}
              </p>
              {rail.blocker ? <p className="echo-muted">Blocked · {rail.blocker.replaceAll('_', ' ')}</p> : null}
              {rail.quote ? (
                <p>
                  {rail.quote.fiat_amount} {rail.quote.fiat_currency} ↔ {rail.quote.crypto_amount}{' '}
                  {rail.quote.asset}
                </p>
              ) : null}
              {comingSoon ? (
                <>
                  <Alert variant="info">Waitlist. Not selectable for money yet.</Alert>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      window.location.href =
                        'mailto:?subject=Rheza%20Majors%20waitlist&body=Please%20notify%20me%20when%20this%20rail%20is%20live.';
                    }}
                  >
                    Notify me
                  </Button>
                </>
              ) : null}
              <Button
                disabled={!canUse}
                onClick={() => {
                  emitWidgetEvent({
                    type: 'rail_selected',
                    detail: { provider: rail.provider, capability: rail.capability },
                  });
                  onChoose(rail);
                }}
              >
                {canUse ? 'Use this rail' : 'Not available'}
              </Button>
            </article>
          );
        })}
      </div>
    </Card>
  );
}
