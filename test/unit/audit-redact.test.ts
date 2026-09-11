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

  it('redacts KYC, seed, and webhook-secret keys', () => {
    const redacted = redactAuditChanges({
      kyc: { status: 'approved' },
      aadhaar: '1234',
      pan: 'ABCDE1234F',
      documents: [{ url: 'https://example' }],
      seed_phrase: 'abandon abandon',
      private_key: '0xabc',
      webhook_secret: 'whsec_test',
      totp: '123456',
      amount: '50',
    });

    expect(redacted.kyc).toBe('[redacted]');
    expect(redacted.aadhaar).toBe('[redacted]');
    expect(redacted.pan).toBe('[redacted]');
    expect(redacted.documents).toBe('[redacted]');
    expect(redacted.seed_phrase).toBe('[redacted]');
    expect(redacted.private_key).toBe('[redacted]');
    expect(redacted.webhook_secret).toBe('[redacted]');
    expect(redacted.totp).toBe('[redacted]');
    expect(redacted.amount).toBe('50');
  });
});
