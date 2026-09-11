import { describe, expect, it } from 'vitest';

import {
  formatBaseUnits,
  formatDecimalDisplay,
  isValidAmount,
} from '../../dashboard/lib/forms/amount.ts';

describe('display amount helpers', () => {
  it('accepts positive decimals and rejects junk', () => {
    expect(isValidAmount('10.50')).toBe(true);
    expect(isValidAmount('0.000001')).toBe(true);
    expect(isValidAmount('0')).toBe(false);
    expect(isValidAmount('1.1234567')).toBe(false);
    expect(isValidAmount('-1')).toBe(false);
  });

  it('formats decimal strings without IEEE-754 rounding', () => {
    expect(formatDecimalDisplay('1000000.25')).toBe('1,000,000.25');
    expect(formatDecimalDisplay('0.10')).toBe('0.10');
  });

  it('formats base units from integer strings', () => {
    expect(formatBaseUnits('1000000', 6)).toBe('1');
    expect(formatBaseUnits('123456', 6)).toBe('0.123456');
    expect(formatBaseUnits('1500000', 6)).toBe('1.5');
  });
});
