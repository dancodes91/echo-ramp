import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';

describe('BCB webhook signature', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('verifies X-BCB-SIGNATURE HMAC-SHA256 digest', async () => {
    vi.stubEnv('BCB_WEBHOOK_SECRET', 'bcb-webhook-secret');
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('DEV_SKIP_BCB_WEBHOOK_SIG', 'false');

    const { BcbAdapter } = await import('../../src/adapters/bcb.adapter.js');
    const adapter = new BcbAdapter();
    const body = '{"transactions":[{"id":"1","credit":true}]}';
    const signature = createHmac('sha256', 'bcb-webhook-secret').update(body).digest('hex');

    expect(adapter.verifyWebhookSignature(body, signature)).toBe(true);
    expect(adapter.verifyWebhookSignature(body, '0'.repeat(64))).toBe(false);
  });

  it('allows unsigned webhooks in test mode when secret is unset', async () => {
    vi.stubEnv('NODE_ENV', 'test');
    delete process.env.BCB_WEBHOOK_SECRET;

    const { BcbAdapter } = await import('../../src/adapters/bcb.adapter.js');
    const adapter = new BcbAdapter();

    expect(adapter.verifyWebhookSignature('{}', undefined)).toBe(true);
  });
});
