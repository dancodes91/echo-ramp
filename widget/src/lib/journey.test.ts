import { describe, expect, it } from 'vitest';

import { isComingSoonRail, isPalisadeLegacySession, sessionDirectionToRail } from './journey.js';

describe('isPalisadeLegacySession', () => {
  it('is off unless the Palisade flag is set', () => {
    expect(isPalisadeLegacySession({ source_asset: 'RLUSD', target_asset: 'USD' }, false)).toBe(
      false,
    );
  });

  it('uses Palisade only for RLUSD sessions when the flag is on', () => {
    expect(isPalisadeLegacySession({ source_asset: 'RLUSD', target_asset: 'USD' }, true)).toBe(
      true,
    );
    expect(isPalisadeLegacySession({ source_asset: 'USDC', target_asset: 'USD' }, true)).toBe(
      false,
    );
  });
});

describe('isComingSoonRail', () => {
  it('lists catalog-only majors rails', () => {
    expect(isComingSoonRail('lydiam')).toBe(true);
    expect(isComingSoonRail('honeycoin')).toBe(false);
  });
});

describe('sessionDirectionToRail', () => {
  it('maps session directions onto picker directions', () => {
    expect(sessionDirectionToRail('off_ramp')).toBe('offramp');
    expect(sessionDirectionToRail('on_ramp')).toBe('onramp');
    expect(sessionDirectionToRail(undefined)).toBe('onramp');
  });
});
