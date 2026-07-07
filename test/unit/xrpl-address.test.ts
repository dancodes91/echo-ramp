import { describe, expect, it } from 'vitest';

import { isValidXrplClassicAddress } from '../../src/lib/xrpl-address.js';

describe('isValidXrplClassicAddress', () => {
  it('accepts a known valid XRPL classic address', () => {
    expect(isValidXrplClassicAddress('rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh')).toBe(true);
  });

  it('rejects addresses without r prefix', () => {
    expect(isValidXrplClassicAddress('Hb9CJAWyB4rj91VRWn96DkukG4bwdtyTh')).toBe(false);
  });

  it('rejects addresses that are too short', () => {
    expect(isValidXrplClassicAddress('rHb9CJAWyB4')).toBe(false);
  });

  it('rejects invalid base58 characters', () => {
    expect(isValidXrplClassicAddress('r0OIlHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh')).toBe(false);
  });
});
