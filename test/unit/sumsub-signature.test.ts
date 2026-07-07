import { describe, expect, it } from 'vitest';

import { signSumsubRequest, verifySumsubWebhookDigest } from '../../src/lib/sumsub-signature.js';

describe('sumsub-signature', () => {
  it('signs requests per Sumsub HMAC spec', () => {
    const secret = 'test-secret-key';
    const ts = '1607551635';
    const method = 'POST';
    const path = '/resources/accessTokens/sdk';
    const body = '{"userId":"user-1","levelName":"basic-kyc-level"}';

    const sig = signSumsubRequest(secret, method, path, body, ts);
    expect(sig).toMatch(/^[a-f0-9]{64}$/);
    expect(signSumsubRequest(secret, method, path, body, ts)).toBe(sig);
  });

  it('verifies webhook digest', async () => {
    const secret = 'webhook-secret';
    const body = '{"type":"applicantReviewed"}';

    const { createHmac } = await import('node:crypto');
    const expected = createHmac('sha256', secret).update(body).digest('hex');

    expect(verifySumsubWebhookDigest(secret, body, expected)).toBe(true);
    expect(verifySumsubWebhookDigest(secret, body, 'deadbeef')).toBe(false);
  });
});
