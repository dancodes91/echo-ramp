import { describe, expect, it } from 'vitest';

import { deriveLedgerDirection } from '../../src/domain/ledger-direction.js';
import { LedgerEventType } from '../../src/types/index.js';

describe('deriveLedgerDirection', () => {
  it('maps inbound value movements to in', () => {
    expect(deriveLedgerDirection(LedgerEventType.FiatDeposit)).toBe('in');
    expect(deriveLedgerDirection(LedgerEventType.CryptoDeposit)).toBe('in');
    expect(deriveLedgerDirection(LedgerEventType.OnRamp)).toBe('in');
  });

  it('maps outbound value movements to out', () => {
    expect(deriveLedgerDirection(LedgerEventType.FiatWithdrawal)).toBe('out');
    expect(deriveLedgerDirection(LedgerEventType.CryptoWithdrawal)).toBe('out');
    expect(deriveLedgerDirection(LedgerEventType.OffRamp)).toBe('out');
  });

  it('maps attribution events to neutral', () => {
    expect(deriveLedgerDirection(LedgerEventType.StateChange)).toBe('neutral');
    expect(deriveLedgerDirection(LedgerEventType.Fee)).toBe('neutral');
    expect(deriveLedgerDirection(LedgerEventType.InternalTransfer)).toBe('neutral');
  });
});
