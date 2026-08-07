'use client';

import type { SessionDirection } from '@/lib/types';
import { Card } from '@/components/ui/Card';

export function CreateSessionCard({
  direction,
  amount,
  currency,
  busy,
  onDirectionChange,
  onAmountChange,
  onCurrencyChange,
  onCreate,
}: {
  direction: SessionDirection;
  amount: string;
  currency: string;
  busy: boolean;
  onDirectionChange: (value: SessionDirection) => void;
  onAmountChange: (value: string) => void;
  onCurrencyChange: (value: string) => void;
  onCreate: () => void;
}) {
  return (
    <Card
      title="Create session"
      hint="Pick a corridor, then mount the real widget against the stub API. Prefer Off-ramp for the fastest Sam demo."
    >
      <div className="session-form">
        <div className="corridor corridor--inline">
          {(
            [
              ['off_ramp', 'Off-ramp'],
              ['on_ramp', 'On-ramp'],
              ['wallet_to_wallet', 'W2W'],
            ] as const
          ).map(([value, label]) => (
            <label key={value}>
              <input
                type="radio"
                name="direction"
                value={value}
                checked={direction === value}
                onChange={() => onDirectionChange(value)}
              />
              {label}
            </label>
          ))}
        </div>
        <div className="field field--inline">
          <label htmlFor="amount">Amount</label>
          <input
            id="amount"
            type="text"
            value={amount}
            onChange={(e) => onAmountChange(e.target.value)}
          />
        </div>
        <div className="field field--inline">
          <label htmlFor="currency">Currency</label>
          <input
            id="currency"
            type="text"
            value={currency}
            maxLength={3}
            onChange={(e) => onCurrencyChange(e.target.value)}
          />
        </div>
        <button className="btn btn--primary" type="button" disabled={busy} onClick={onCreate}>
          {busy ? 'Creating…' : 'Create session & mount widget'}
        </button>
      </div>
    </Card>
  );
}
