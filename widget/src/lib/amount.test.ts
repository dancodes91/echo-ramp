import { describe, expect, it } from 'vitest';

import { chainIdFromCaip2, decimalToBaseUnits, formatDecimalDisplay, isValidAmount } from './amount.js';

describe('isValidAmount', () => {
  it('accepts plain positive decimals', () => {
    expect(isValidAmount('1')).toBe(true);
    expect(isValidAmount('250.50')).toBe(true);
    expect(isValidAmount('0')).toBe(false);
    expect(isValidAmount('1e2')).toBe(false);
  });
});

describe('formatDecimalDisplay', () => {
  it('groups without using IEEE-754', () => {
    expect(formatDecimalDisplay('2500000.25')).toBe('2,500,000.25');
    expect(formatDecimalDisplay('')).toBe('—');
  });
});

describe('decimalToBaseUnits', () => {
  it('converts USDC-style amounts with bigint', () => {
    expect(decimalToBaseUnits('10.5', 6).toString()).toBe('10500000');
    expect(decimalToBaseUnits('1', 6).toString()).toBe('1000000');
  });
});

describe('chainIdFromCaip2', () => {
  it('reads the numeric chain id', () => {
    expect(chainIdFromCaip2('eip155:8453')).toBe(8453);
    expect(chainIdFromCaip2('EIP155:1')).toBe(1);
  });
});
