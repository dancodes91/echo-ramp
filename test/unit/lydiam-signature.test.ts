import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';

describe('lydiam webhook signature', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('verifies X-Lydiam-Signature HMAC-SHA256 digest', async () => {
    vi.stubEnv('LYDIAM_WEBHOOK_SECRET', 'lydiam-webhook-secret');
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('DEV_SKIP_LYDIAM_WEBHOOK_SIG', 'false');

    const { getLydiamHttpClient } = await import('../../src/adapters/lydiam/lydiam-http.client.js');
    const client = getLydiamHttpClient();
    const body = '{"event_type":"compliance_submission_updated"}';
    const signature = createHmac('sha256', 'lydiam-webhook-secret').update(body).digest('hex');

    expect(client.verifyWebhookSignature(body, signature)).toBe(true);
    expect(client.verifyWebhookSignature(body, 'bad-signature')).toBe(false);
  });
});
