import { describe, expect, it } from 'vitest';

import { isValidEvmAddress, normalizeEvmAddress } from '../../src/lib/evm-address.js';

describe('isValidEvmAddress', () => {
  it('accepts a 20-byte hex address', () => {
    expect(isValidEvmAddress('0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238')).toBe(true);
  });

  it('rejects missing 0x prefix', () => {
    expect(isValidEvmAddress('1c7D4B196Cb0C7B01d743Fbc6116a902379C7238')).toBe(false);
  });

  it('rejects XRPL classic addresses', () => {
    expect(isValidEvmAddress('rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh')).toBe(false);
  });

  it('rejects short hex', () => {
    expect(isValidEvmAddress('0x1234')).toBe(false);
  });
});

describe('normalizeEvmAddress', () => {
  it('lowercases hex for uniqueness', () => {
    expect(normalizeEvmAddress('0x1C7D4B196CB0C7B01D743FBC6116A902379C7238')).toBe(
      '0x1c7d4b196cb0c7b01d743fbc6116a902379c7238',
    );
  });
});
