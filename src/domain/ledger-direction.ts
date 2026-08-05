import { LedgerEventType } from '../types/index.js';

export type LedgerDirection = 'in' | 'out' | 'neutral';

/** Default value-flow direction for a ledger event type (attribution, not balance). */
export function deriveLedgerDirection(eventType: LedgerEventType): LedgerDirection {
  switch (eventType) {
    case LedgerEventType.FiatDeposit:
    case LedgerEventType.CryptoDeposit:
    case LedgerEventType.OnRamp:
      return 'in';
    case LedgerEventType.FiatWithdrawal:
    case LedgerEventType.CryptoWithdrawal:
    case LedgerEventType.OffRamp:
      return 'out';
    default:
      return 'neutral';
  }
}
