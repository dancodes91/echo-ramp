import { describe, expect, it } from 'vitest';

import { hashApiKey } from '../../src/lib/crypto.js';
import {
  apiKeyPrefix,
  generateIntegratorCredentials,
} from '../../src/lib/integrator-credentials.js';

describe('integrator credentials', () => {
  it('generates distinct key/secret pairs with a hash and prefix', () => {
    const first = generateIntegratorCredentials();
    const second = generateIntegratorCredentials();

    expect(first.apiKey.startsWith('echo_ak_')).toBe(true);
    expect(first.apiSecret.startsWith('echo_as_')).toBe(true);
    expect(first.apiKey).not.toBe(second.apiKey);
    expect(first.apiSecret).not.toBe(second.apiSecret);
    expect(first.apiKeyHash).toBe(hashApiKey(first.apiKey));
    expect(first.apiKeyPrefix).toBe(apiKeyPrefix(first.apiKey));
    expect(first.apiKeyPrefix).toHaveLength(12);
  });
});
