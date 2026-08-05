import { describe, expect, it } from 'vitest';

import { redactAuditChanges } from '../../src/services/audit.service.js';

describe('redactAuditChanges', () => {
  it('redacts secret-like keys and truncates wallet addresses', () => {
    const redacted = redactAuditChanges({
      access_token: 'secret-token',
      public_token: 'public',
      nested: { api_secret: 'x', ok: true },
      address: 'rN7n7otQDd6FczFgLdlqtyMVrn3rHiM5bH',
      amount: '100',
    });

    expect(redacted.access_token).toBe('[redacted]');
    expect(redacted.public_token).toBe('[redacted]');
    expect(redacted.nested).toEqual({ api_secret: '[redacted]', ok: true });
    expect(redacted.address).toBe('…M5bH');
    expect(redacted.amount).toBe('100');
  });
});
