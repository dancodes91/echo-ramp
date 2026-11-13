import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';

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

  it('verifies webhook digest', () => {
    const secret = 'webhook-secret';
    const body = '{"type":"applicantReviewed"}';
    const expected = createHmac('sha256', secret).update(body).digest('hex');

    expect(verifySumsubWebhookDigest(secret, body, expected)).toBe(true);
    expect(verifySumsubWebhookDigest(secret, body, 'deadbeef')).toBe(false);
  });

  it('honours the X-Payload-Digest-Alg header', () => {
    const secret = 'webhook-secret';
    const body = '{"type":"applicantReviewed"}';
    const sha256 = createHmac('sha256', secret).update(body).digest('hex');
    const sha512 = createHmac('sha512', secret).update(body).digest('hex');
    const sha1 = createHmac('sha1', secret).update(body).digest('hex');

    expect(verifySumsubWebhookDigest(secret, body, sha256, 'HMAC_SHA256_HEX')).toBe(true);
    expect(verifySumsubWebhookDigest(secret, body, sha512, 'HMAC_SHA512_HEX')).toBe(true);
    expect(verifySumsubWebhookDigest(secret, body, sha256, 'HMAC_SHA512_HEX')).toBe(false);
    expect(verifySumsubWebhookDigest(secret, body, sha1, 'HMAC_SHA1_HEX')).toBe(false);
    expect(verifySumsubWebhookDigest(secret, body, sha256, 'MD5')).toBe(false);
    expect(verifySumsubWebhookDigest(secret, body, undefined, 'HMAC_SHA256_HEX')).toBe(false);
  });
});

describe('SumsubAdapter webhook secret', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('verifies with SUMSUB_WEBHOOK_SECRET, not the API secret key', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('DEV_SKIP_SUMSUB_WEBHOOK_SIG', 'false');
    vi.stubEnv('SUMSUB_SECRET_KEY', 'api-secret-key');
    vi.stubEnv('SUMSUB_WEBHOOK_SECRET', 'dedicated-webhook-secret');

    const { SumsubAdapter } = await import('../../src/adapters/sumsub.adapter.js');
    const adapter = new SumsubAdapter();
    const body = '{"type":"applicantReviewed"}';
    const withWebhookSecret = createHmac('sha256', 'dedicated-webhook-secret').update(body).digest('hex');
    const withApiSecret = createHmac('sha256', 'api-secret-key').update(body).digest('hex');

    expect(adapter.verifyWebhook(body, withWebhookSecret, 'HMAC_SHA256_HEX')).toBe(true);
    expect(adapter.verifyWebhook(body, withApiSecret, 'HMAC_SHA256_HEX')).toBe(false);
  });

  it('fails closed outside test when the webhook secret is missing', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('DEV_SKIP_SUMSUB_WEBHOOK_SIG', 'false');
    vi.stubEnv('SUMSUB_SECRET_KEY', 'api-secret-key');
    vi.stubEnv('SUMSUB_WEBHOOK_SECRET', '');

    const { SumsubAdapter } = await import('../../src/adapters/sumsub.adapter.js');
    const adapter = new SumsubAdapter();
    const body = '{"type":"applicantReviewed"}';
    const withApiSecret = createHmac('sha256', 'api-secret-key').update(body).digest('hex');

    expect(adapter.verifyWebhook(body, withApiSecret)).toBe(false);
  });
});
