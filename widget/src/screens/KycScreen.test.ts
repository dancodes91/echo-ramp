import { describe, expect, it } from 'vitest';

import { isStubSumsubToken } from './KycScreen.js';

describe('isStubSumsubToken', () => {
  it('detects Echo stub tokens so WebSDK is not launched', () => {
    expect(isStubSumsubToken('stub-sumsub-token-user-1')).toBe(true);
    expect(isStubSumsubToken('eyJhbGciOiJIUzI1NiJ9.live.token')).toBe(false);
  });
});
