'use client';

import type { SessionDirection } from '@/lib/types';
import { Card } from '@/components/ui/Card';

export function CreateSessionCard({
  direction,
  amount,
  currency,
  busy,
  palisadeDemo,
  onDirectionChange,
  onAmountChange,
  onCurrencyChange,
  onPalisadeDemoChange,
  onCreate,
}: {
  direction: SessionDirection;
  amount: string;
  currency: string;
  busy: boolean;
  palisadeDemo: boolean;
  onDirectionChange: (value: SessionDirection) => void;
  onAmountChange: (value: string) => void;
  onCurrencyChange: (value: string) => void;
  onPalisadeDemoChange: (value: boolean) => void;
  onCreate: () => void;
}) {
  return (
    <Card
      title="Create session"
      hint="Rails embed uses USDC. Palisade XRPL is a gated demo and still needs VITE_ENABLE_PALISADE_XRPL on the widget."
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
        <label>
          <input
            type="checkbox"
            checked={palisadeDemo}
            onChange={(event) => onPalisadeDemoChange(event.target.checked)}
          />
          Palisade XRPL demo (RLUSD)
        </label>
        <button className="btn btn--primary" type="button" disabled={busy} onClick={onCreate}>
          {busy ? 'Creating…' : 'Create session & mount widget'}
        </button>
      </div>
    </Card>
  );
}
